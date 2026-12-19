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
  validateExport,
  safePath,
  planExport,
  applyExport,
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
  ).toHaveLength(1);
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
it("inherits global context, permits project-only and disabled inheritance, blocks private leaks", async () => {
  await initialize(home, "global");
  await initialize(join(project, ".contextant"), "project");
  const workspace = await loadWorkspace({ home, dir: project });
  expect(workspace.resolution.entries.map((e) => e.scope)).toEqual([
    "global",
    "project",
  ]);
  expect(validateExport(workspace).documents).toHaveLength(1);
  expect(validateExport(workspace, true).documents).toHaveLength(2);
  expect(
    (await loadWorkspace({ home, dir: project, projectOnly: true })).resolution
      .entries,
  ).toHaveLength(1);
  await writeFile(
    join(project, ".contextant", "config.yaml"),
    "schema_version: 1\ninherit_global: false\n",
  );
  expect(
    (await loadWorkspace({ home, dir: project })).resolution.entries.map(
      (e) => e.scope,
    ),
  ).toEqual(["project"]);
});
it("scans source frontmatter even when private content is excluded", async () => {
  await initialize(home, "global");
  const file = join(home, "context", "preferences.md");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace(
      "type: context",
      'api_key: "sk-proj-abcdefghijklmnopqrstuvwxyz123456"\ntype: context',
    ),
  );
  const workspace = await loadWorkspace({ home, global: true });
  expect(() => validateExport(workspace)).toThrow(/Secret/);
});
it("previews and copies legacy sources without changing originals, detects conflicts", async () => {
  const legacy = join(home, "global");
  await mkdir(legacy, { recursive: true });
  const source =
    "---\nid: old\ntype: context\nscope: global\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\n# Legacy";
  await writeFile(join(legacy, "old.md"), source);
  expect(await migrate(home)).toHaveLength(1);
  await initialize(home, "global");
  expect(
    (await loadWorkspace({ home, global: true })).resolution.documents[0]?.body,
  ).toContain("Legacy");
  expect(await migrate(home, true)).toHaveLength(1);
  expect(await migrate(home, true)).toEqual([]);
  expect(await readFile(join(legacy, "old.md"), "utf8")).toBe(source);
  await writeFile(join(home, "context", "old.md"), "conflict");
  await expect(migrate(home)).rejects.toThrow(/conflict/);
});

it("rejects collisions between legacy root and global files before migration writes", async () => {
  await initialize(home, "global");
  await mkdir(join(home, "global"));
  const source = await readFile(
    join(home, "context", "preferences.md"),
    "utf8",
  );
  await writeFile(join(home, "same.md"), source);
  await writeFile(join(home, "global", "same.md"), source + "\nDifferent");
  await expect(migrate(home, true)).rejects.toThrow(/conflict/);
  await expect(readFile(join(home, "context", "same.md"))).rejects.toThrow();
});
it("rejects traversal and linked paths, preserves authored files, protects stale export previews", async () => {
  await expect(safePath(project, join(root, "outside"))).rejects.toThrow();
  await mkdir(home);
  await symlink(home, join(project, "linked"), "junction");
  await expect(
    safePath(project, join(project, "linked", "file")),
  ).rejects.toThrow(/links/);
  const file = join(project, "AGENTS.md");
  await writeFile(file, "# User instructions\n");
  const plan = await planExport(project, [
    { path: "AGENTS.md", content: "Managed instructions\n" },
  ]);
  await applyExport(project, plan);
  expect(await readFile(file, "utf8")).toContain("# User instructions");
  expect(
    await planExport(project, [
      { path: "AGENTS.md", content: "Managed instructions\n" },
    ]),
  ).toEqual([]);
  const second = await planExport(project, [
    { path: "AGENTS.md", content: "Updated\n" },
  ]);
  await writeFile(file, "External change");
  await expect(applyExport(project, second)).rejects.toThrow(/changed/);
  expect(await readFile(file, "utf8")).toBe("External change");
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

it("keeps legacy documents in the resolver when creating a new context source", async () => {
  await mkdir(home);
  const existing =
    "---\nid: legacy\ntype: context\nscope: global\nvisibility: private\nschema_version: 1\nupdated_at: 2026-12-19\n---\nLegacy instructions.";
  await writeFile(join(home, "legacy.md"), existing);
  const store = createContextStore(home);
  expect(await store.create("additional", "global")).toBe("additional.md");
  const workspace = await loadWorkspace({ home, global: true });
  expect(
    workspace.resolution.documents.map((document) => document.frontmatter.id),
  ).toEqual(["additional", "legacy"]);
  expect(await readFile(join(home, "legacy.md"), "utf8")).toBe(existing);
});
