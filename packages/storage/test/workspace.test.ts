import {
  mkdtemp,
  mkdir,
  readFile,
  realpath,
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
  root = await mkdtemp(join(tmpdir(), "anything2context-hybrid-"));
  home = join(root, "home");
  project = join(root, "project");
  await mkdir(project);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
it("initializes independently, idempotently, supports environment and explicit home", async () => {
  vi.stubEnv("A2C_HOME", home);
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
  await initialize(join(project, ".a2c"), "project");
  await registerProject(home, project);
  const nested = join(project, "src", "nested");
  await mkdir(nested, { recursive: true });
  const registered = await realpath(project);
  expect(await discoverProject(nested, home)).toBe(registered);
  expect(await registeredProjects(home)).toEqual([registered]);
  const second = join(root, "second");
  await initialize(join(second, ".a2c"), "project");
  await writeFile(
    join(second, ".a2c", "project.md"),
    (
      await readFile(
        join(second, ".a2c", "project.md"),
        "utf8",
      )
    ).replace("Describe project instructions here.", "Unique second project"),
  );
  expect(
    JSON.stringify(await loadWorkspace({ home, dir: project })),
  ).not.toContain("Unique second project");
  await initialize(join(nested, ".a2c"), "project");
  expect(await discoverProject(nested, home)).toBe(await realpath(nested));
});
it("resolves global and project context while keeping their skills isolated", async () => {
  const local = join(project, ".a2c");
  await initialize(home, "global");
  await initialize(local, "project");
  const source = await readFile(join(local, "project.md"), "utf8");
  const globalFile = join(home, "preferences.md");
  const rulesFile = join(local, "rules", "notes.md");
  const globalSkill = join(home, "skills", "review");
  const projectSkill = join(project, ".agents", "skills", "testing");
  await mkdir(join(local, "rules"));
  await mkdir(globalSkill, { recursive: true });
  await mkdir(projectSkill, { recursive: true });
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
    source.slice(0, source.indexOf("\n---", 3) + 4).replace("scope: project", "scope: global").replace("id: project-context", "id: global-preferences") +
      "\n# Global preferences\nUse consistent terminology.",
  );
  await writeFile(rulesFile, source + "\nRule legacy" + ignoredCredential);
  const workspace = await loadWorkspace({ home, dir: project });
  expect(workspace.resolution.entries.map((e) => e.scope)).toEqual(["global", "project"]);
  expect(() => validateWorkspace(workspace)).not.toThrow();
  expect(workspace.skills.map(({ name, active }) => [name, active])).toEqual([
    ["testing", true],
  ]);
  expect(
    (await loadWorkspace({ home, dir: project, projectOnly: true })).skills.map(
      ({ name, active }) => [name, active],
    ),
  ).toEqual([
    ["testing", true],
  ]);
  expect(await readFile(globalFile, "utf8")).toContain("Global preferences");
  expect(await readFile(rulesFile, "utf8")).toContain("Rule legacy");
});

it("scans project source frontmatter even when private", async () => {
  const local = join(project, ".a2c");
  await initialize(local, "project");
  const file = join(local, "project.md");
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
  const local = join(project, ".a2c");
  const folder = join(local, "planning");
  await mkdir(folder, { recursive: true });
  const name = "planning/09-build-plan.md";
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
  const local = join(project, ".a2c");
  await mkdir(join(local, "context"), { recursive: true });
  const source =
    "---\nid: old\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\n# Legacy";
  await writeFile(join(local, "context", "old.md"), source);
  const preview = await migrate(local);
  expect(preview.files).toHaveLength(1);
  await initialize(local, "project");
  expect((await loadWorkspace({ home, dir: project })).resolution.documents[0]?.body).toContain("Legacy");
  await writeFile(join(local, "old.md"), "conflict");
  expect((await migrate(local)).conflicts).toEqual([join(local, "old.md")]);
  await expect(migrate(local, true, preview.token)).rejects.toThrow(/changed/i);
  await rm(join(local, "old.md"));
  const current = await migrate(local);
  expect((await migrate(local, true, current.token)).applied).toHaveLength(1);
  expect((await migrate(local)).files).toEqual([]);
  expect(await readFile(join(local, "context", "old.md"), "utf8")).toBe(source);
  expect(await readFile(join(local, "old.md"), "utf8")).toBe(source);
  expect((await loadWorkspace({ home, dir: project })).resolution.documents).toHaveLength(1);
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
  const local = join(project, ".a2c");
  await initialize(local, "project");
  const source = join(local, "project.md");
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

it("duplicates Context documents with independent IDs and preserves private metadata", async () => {
  const local = join(project, ".a2c");
  await mkdir(local);
  const store = createContextStore(local);
  await store.createFolder("notes");
  const original = await store.create("api", "notes");
  const document = await store.read(original);
  await store.write(original, document.revision, "# Draft instructions\n");
  await writeFile(join(local, "notes", "API-COPY.md"), "# Existing case-insensitive collision");
  const copies = await Promise.all([store.duplicate(original), store.duplicate(original)]);
  expect(copies).toEqual(["notes/api-copy-2.md", "notes/api-copy-3.md"]);
  for (const path of copies) {
    const copy = await store.read(path);
    expect(copy.body).toBe("# Draft instructions\n");
    expect(copy.metadata).toEqual({ ...document.metadata, id: path.slice(0, -3) });
  }
  expect(await readFile(join(local, "notes", "API-COPY.md"), "utf8")).toBe("# Existing case-insensitive collision");
  await expect(store.duplicate("../escape.md")).rejects.toMatchObject({ status: 400 });
});

it("reviews Context moves, rechecks revisions, and rejects invalid destinations", async () => {
  const local = join(project, ".a2c");
  await mkdir(local);
  const store = createContextStore(local);
  await store.createFolder("source");
  await store.createFolder("child", "source");
  await store.createFolder("target");
  await store.create("notes", "source");
  await expect(store.moveItem("source", "source/child", "folder")).rejects.toMatchObject({ status: 400 });
  await expect(store.moveItem("source", "../outside", "folder")).rejects.toMatchObject({ status: 400 });
  const plan = await store.moveItem("source", "target", "folder");
  expect(plan.affected).toEqual(["source", "source/child", "source/notes.md"]);
  await writeFile(join(local, "source", "notes.md"), "# Changed on disk");
  await expect(store.moveItem("source", "target", "folder", plan.token)).rejects.toMatchObject({ status: 412 });
  const fresh = await store.moveItem("source", "target", "folder");
  await store.moveItem("source", "target", "folder", fresh.token);
  expect((await store.read("target/source/notes.md")).body).toBe("# Changed on disk");
  await writeFile(join(local, "NOTES.md"), "# Existing");
  await expect(store.moveItem("target/source/notes.md", "", "document")).rejects.toMatchObject({ status: 412 });
  expect(await readFile(join(local, "NOTES.md"), "utf8")).toBe("# Existing");
});

it("creates one-level folders and keeps legacy documents in the resolver", async () => {
  const local = join(project, ".a2c");
  await mkdir(local);
  const existing =
    "---\nid: legacy\ntype: context\nscope: project\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\nLegacy instructions.";
  await writeFile(join(local, "legacy.md"), existing);
  const store = createContextStore(local);
  expect(await store.createFolder("backend")).toBe("backend");
  expect(await createContextStore(local).list()).toEqual({
    files: ["legacy.md"],
    folders: ["backend"],
  });
  await expect(store.createFolder("backend")).rejects.toMatchObject({
    status: 412,
  });
  expect(await store.createFolder("backend/deeper")).toBe("backend-deeper");
  expect(await store.createFolder("nul")).toBe("folder-nul");
  expect(await store.create("com1")).toBe("document-com1.md");
  await expect(store.create("api", "../outside")).rejects.toMatchObject({
    status: 400,
  });
  await expect(store.create("api", "backend/deeper")).rejects.toMatchObject({
    status: 404,
  });
  await expect(store.create("api", "missing")).rejects.toMatchObject({
    status: 404,
  });
  expect(await store.create("api")).toBe("api.md");
  expect(await store.create("api", "backend")).toBe("backend/api.md");
  expect(await store.createFolder("frontend")).toBe("frontend");
  expect(await store.create("api", "frontend")).toBe("frontend/api.md");
  await expect(store.create("api", "backend")).rejects.toMatchObject({
    status: 412,
  });
  const doc = await store.read("backend/api.md");
  expect(doc.metadata).toMatchObject({
    id: "backend/api",
    scope: "project",
    visibility: "private",
  });
  await store.write("backend/api.md", doc.revision, "# Backend API\n");
  const frontend = await store.read("frontend/api.md");
  expect(frontend.metadata.id).toBe("frontend/api");
  await writeFile(
    join(local, "frontend", "api.md"),
    existing
      .replace("id: legacy", "id: frontend/api")
      .replace("type: context", "type: context\nprofiles: [debugging]")
      .replace("Legacy instructions.", "# Frontend API\n"),
  );
  await writeFile(
    join(local, "collision.md"),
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
  ).toEqual(["api", "backend/api", "document-com1", "duplicate", "legacy"]);
  expect(
    (
      await loadWorkspace({ home, dir: project, profile: "debugging" })
    ).resolution.documents.map(({ frontmatter }) => frontmatter.id),
  ).toContain("frontend/api");
  expect(await readFile(join(local, "legacy.md"), "utf8")).toBe(existing);
  await mkdir(home);
  await symlink(home, join(local, "linked"), "junction");
  await expect(store.create("api", "linked")).rejects.toMatchObject({
    status: 400,
  });
});
