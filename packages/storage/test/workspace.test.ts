import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createContextStore,
  initialize,
  discoverProject,
  loadWorkspace,
  resolveContextHome,
  registerProject,
  registeredProjects,
  migrate,
  validateWorkspace,
  safePath,
} from "../src/index.js";
let root: string, home: string, project: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "contextant-hybrid-"));
  home = join(root, "home");
  project = join(root, "project");
  await mkdir(project);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
it("initializes independently, idempotently, supports environment and explicit home", async () => {
  vi.stubEnv("CONTEXTANT_HOME", home);
  expect(resolveContextHome()).toBe(home);
  expect(resolveContextHome(project)).toBe(project);
  expect((await initialize(home, "global")).length).toBeGreaterThan(2);
  const config = await readFile(join(home, "config.yaml"), "utf8");
  expect(await initialize(home, "global")).toEqual([]);
  expect(await readFile(join(home, "config.yaml"), "utf8")).toBe(config);
  expect(
    (await loadWorkspace({ home, global: true })).resolution.entries,
  ).toHaveLength(0);
});
it("discovers nearest project from nested directories and isolates registered projects", async () => {
  await initialize(home, "global");
  await initialize(join(project, ".contextant"), "project");
  await registerProject(home, project);
  const nested = join(project, "src", "nested");
  await mkdir(nested, { recursive: true });
  expect(await discoverProject(nested, home)).toBe(project);
  expect(await registeredProjects(home)).toEqual([project]);
  const second = join(root, "second");
  await initialize(join(second, ".contextant"), "project");
  await writeFile(
    join(second, ".contextant", "context", "project.md"),
    (
      await readFile(
        join(second, ".contextant", "context", "project.md"),
        "utf8",
      )
    ).replace("Describe project instructions here.", "Unique second project"),
  );
  expect(
    JSON.stringify(await loadWorkspace({ home, dir: project })),
  ).not.toContain("Unique second project");
  await initialize(join(nested, ".contextant"), "project");
  expect(await discoverProject(nested, home)).toBe(nested);
});
it("resolves only project Context, while keeping old Global Context and Rules on disk", async () => {
  const local = join(project, ".contextant");
  await initialize(home, "global");
  await initialize(local, "project");
  const source = await readFile(join(local, "context", "project.md"), "utf8");
  const globalFile = join(home, "context", "preferences.md");
  const rulesFile = join(local, "rules", "notes.md");
  const globalSkill = join(home, "skills", "review");
  const projectSkill = join(local, "skills", "testing");
  await mkdir(join(home, "context"));
  await mkdir(join(local, "rules"));
  await mkdir(globalSkill);
  await mkdir(projectSkill);
  await writeFile(
    join(globalSkill, "SKILL.md"),
    "---\nname: review\ndescription: Review changes\n---\nReview context",
  );
  await writeFile(
    join(projectSkill, "SKILL.md"),
    "---\nname: testing\ndescription: Test changes\n---\nTest context",
  );
  await writeFile(
    join(home, "config.yaml"),
    "schema_version: 1\nskills: { review: { enabled: true } }\n",
  );
  await writeFile(
    join(local, "config.yaml"),
    "schema_version: 1\nskills: { testing: { enabled: true } }\n",
  );
  const ignoredCredential =
    '\napi_key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456"';
  await writeFile(
    globalFile,
    source.replace("scope: project", "scope: global") +
      "\nGlobal legacy" +
      ignoredCredential,
  );
  await writeFile(rulesFile, source + "\nRule legacy" + ignoredCredential);
  const workspace = await loadWorkspace({ home, dir: project });
  expect(workspace.resolution.entries.map((e) => e.scope)).toEqual(["project"]);
  expect(() => validateWorkspace(workspace)).not.toThrow();
  expect(workspace.skills.map(({ name, active }) => [name, active])).toEqual([
    ["review", true],
    ["testing", true],
  ]);
  expect(
    (await loadWorkspace({ home, dir: project, projectOnly: true })).skills.map(
      ({ name, active }) => [name, active],
    ),
  ).toEqual([
    ["review", false],
    ["testing", true],
  ]);
  expect(await readFile(globalFile, "utf8")).toContain("Global legacy");
  expect(await readFile(rulesFile, "utf8")).toContain("Rule legacy");
});

it("scans project source frontmatter even when private", async () => {
  const local = join(project, ".contextant");
  await initialize(local, "project");
  const file = join(local, "context", "project.md");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace(
      "type: context",
      'api_key: "sk-proj-abcdefghijklmnopqrstuvwxyz123456"\ntype: context',
    ),
  );
  const workspace = await loadWorkspace({ home, dir: project });
  expect(() => validateWorkspace(workspace)).toThrow(/Secret/);
});

it("opens, resolves, and edits plain Markdown in Context without rewriting it", async () => {
  const local = join(project, ".contextant");
  const folder = join(local, "context", "planning");
  await mkdir(folder, { recursive: true });
  const name = "context/planning/09-build-plan.md";
  const file = join(local, name);
  const original =
    "\uFEFF\r\n# Build plan\r\n\r\n---\r\n\r\nBuild the project.\r\n";
  await writeFile(file, original);
  const store = createContextStore(local);
  expect((await store.list()).files).toEqual([name]);
  const opened = await store.read(name);
  expect(opened.body).toBe(original.slice(1));
  expect(opened.metadata).toMatchObject({
    id: "planning/09-build-plan",
    scope: "project",
    visibility: "private",
    schema_version: 1,
  });
  const workspace = await loadWorkspace({ home, dir: project });
  expect(workspace.resolution.documents).toEqual([
    { body: opened.body, frontmatter: opened.metadata },
  ]);
  expect(await readFile(file, "utf8")).toBe(original);

  const edited = "# Updated build plan\r\n";
  await store.write(name, opened.revision, edited);
  expect(await readFile(file, "utf8")).toBe("\uFEFF" + edited);
  await expect(
    store.write(name, opened.revision, original),
  ).rejects.toMatchObject({
    status: 412,
  });
  await writeFile(file, "---\nscope: global\n---\n# Invalid metadata");
  await expect(store.read(name)).rejects.toMatchObject({ status: 422 });
  await writeFile(file, Buffer.from([0xc3, 0x28]));
  await expect(store.read(name)).rejects.toMatchObject({ status: 422 });
});

it("previews and copies legacy project sources without changing originals", async () => {
  const local = join(project, ".contextant");
  await mkdir(local);
  const source =
    "---\nid: old\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\n# Legacy";
  await writeFile(join(local, "old.md"), source);
  expect(await migrate(local)).toHaveLength(1);
  await initialize(local, "project");
  expect(
    (await loadWorkspace({ home, dir: project })).resolution.documents[0]?.body,
  ).toContain("Legacy");
  expect(await migrate(local, true)).toHaveLength(1);
  expect(await migrate(local, true)).toEqual([]);
  expect(await readFile(join(local, "old.md"), "utf8")).toBe(source);
  expect(
    (await loadWorkspace({ home, dir: project })).resolution.documents,
  ).toHaveLength(1);
  await writeFile(join(local, "context", "old.md"), "conflict");
  await expect(migrate(local)).rejects.toThrow(/conflict/);
});

it("rejects traversal and linked paths", async () => {
  await expect(safePath(project, join(root, "outside"))).rejects.toThrow();
  await mkdir(home);
  await symlink(home, join(project, "linked"), "junction");
  await expect(
    safePath(project, join(project, "linked", "file")),
  ).rejects.toThrow(/links/);
});

it("expands exact block pins without exposing private library content", async () => {
  await initialize(home, "global");
  const local = join(project, ".contextant");
  await initialize(local, "project");
  const source = join(local, "context", "project.md");
  await writeFile(
    source,
    (await readFile(source, "utf8")).replace(
      "type: context",
      'type: context\nincludes: ["style@1.0.0"]',
    ),
  );
  const folder = join(home, "blocks", "style");
  await mkdir(folder, { recursive: true });
  const block =
    "---\nid: style\nname: Style\ntags: []\nversion: 1.0.0\nscope: global\ntype: context\nvisibility: shared\nschema_version: 1\nupdated_at: 2026-12-19\n---\nPinned body";
  const file = join(folder, "1.0.0.md");
  await writeFile(file, block);
  await writeFile(
    join(folder, "1.1.0.md"),
    block.replace("1.0.0", "1.1.0").replace("Pinned body", "Other body"),
  );
  const workspace = await loadWorkspace({ home, dir: project });
  expect(workspace.blocks[0]?.latest).toBe("1.1.0");
  expect(workspace.resolution.documents.at(-1)?.body).toContain("Pinned body");
  await writeFile(
    file,
    block.replace("visibility: shared", "visibility: private"),
  );
  await expect(loadWorkspace({ home, dir: project })).rejects.toThrow(
    "more private",
  );
  await writeFile(
    source,
    (await readFile(source, "utf8")).replace(
      "type: context",
      "type: context\nprofiles: [debugging]",
    ),
  );
  expect((await loadWorkspace({ home, dir: project })).blocks).toEqual([]);
  await expect(
    loadWorkspace({ home, dir: project, profile: "debugging" }),
  ).rejects.toThrow("more private");
});

it("creates one-level folders and keeps legacy documents in the resolver", async () => {
  const local = join(project, ".contextant");
  await mkdir(local);
  const existing =
    "---\nid: legacy\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\nLegacy instructions.";
  await writeFile(join(local, "legacy.md"), existing);
  const store = createContextStore(local);
  expect(await store.createFolder("backend")).toBe("context/backend");
  expect(await createContextStore(local).list()).toEqual({
    files: ["legacy.md"],
    folders: ["context/backend"],
  });
  await expect(store.createFolder("backend")).rejects.toMatchObject({
    status: 412,
  });
  await expect(store.createFolder("backend/deeper")).rejects.toMatchObject({
    status: 400,
  });
  await expect(store.createFolder("nul")).rejects.toMatchObject({
    status: 400,
  });
  await expect(store.create("com1")).rejects.toMatchObject({ status: 400 });
  await expect(store.create("api", "../outside")).rejects.toMatchObject({
    status: 400,
  });
  await expect(store.create("api", "backend/deeper")).rejects.toMatchObject({
    status: 400,
  });
  await expect(store.create("api", "missing")).rejects.toMatchObject({
    status: 404,
  });
  expect(await store.create("api")).toBe("context/api.md");
  expect(await store.create("api", "backend")).toBe("context/backend/api.md");
  expect(await store.createFolder("frontend")).toBe("context/frontend");
  expect(await store.create("api", "frontend")).toBe("context/frontend/api.md");
  await expect(store.create("api", "backend")).rejects.toMatchObject({
    status: 412,
  });
  const doc = await store.read("context/backend/api.md");
  expect(doc.metadata).toMatchObject({
    id: "backend/api",
    scope: "project",
    visibility: "private",
  });
  await store.write("context/backend/api.md", doc.revision, "# Backend API\n");
  const frontend = await store.read("context/frontend/api.md");
  expect(frontend.metadata.id).toBe("frontend/api");
  await writeFile(
    join(local, "context", "frontend", "api.md"),
    existing
      .replace("id: legacy", "id: frontend/api")
      .replace("type: context", "type: context\nprofiles: [debugging]")
      .replace("Legacy instructions.", "# Frontend API\n"),
  );
  await writeFile(
    join(local, "context", "collision.md"),
    existing
      .replace("id: legacy", "id: duplicate")
      .replace("Legacy instructions.", "Distinct instructions."),
  );
  await expect(store.create("duplicate")).rejects.toMatchObject({
    status: 412,
  });
  const workspace = await loadWorkspace({ home, dir: project });
  expect(
    workspace.resolution.documents
      .map(({ frontmatter }) => frontmatter.id)
      .sort(),
  ).toEqual(["api", "backend/api", "duplicate", "legacy"]);
  expect(
    (
      await loadWorkspace({ home, dir: project, profile: "debugging" })
    ).resolution.documents.map(({ frontmatter }) => frontmatter.id),
  ).toContain("frontend/api");
  expect(await readFile(join(local, "legacy.md"), "utf8")).toBe(existing);
  await mkdir(home);
  await symlink(home, join(local, "context", "linked"), "junction");
  await expect(store.create("api", "linked")).rejects.toMatchObject({
    status: 400,
  });
});
