import { afterEach, expect, test } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  addProject,
  applyRestore,
  collectBackup,
  createProjectArchive,
  importProjectArchive,
  instructionStore,
  previewRestore,
} from "../src/index";
import { unzipSync } from "fflate";

const fixtures: string[] = [];
afterEach(async () => {
  for (const path of fixtures.splice(0))
    await rm(path, { recursive: true, force: true });
});

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), "a2c-native-"));
  fixtures.push(base);
  const root = join(base, "repo");
  const home = join(base, "home");
  await mkdir(root);
  const project = await addProject(home, {
    name: "Fixture",
    path: root,
    initialize: true,
  });
  const put = async (path: string, text: string) => {
    const dest = join(root, path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, text);
  };
  return { base, root, home, project, put };
}

test("discovers native rules without traversing links, ignored files or nested projects", async () => {
  const { base, home, root, put } = await fixture();
  await put("AGENTS.md", "# Shared guidance\n");
  await put("src/AGENTS.override.md", "# Scoped guidance\n");
  await put(
    ".claude/rules/backend.md",
    "---\npaths: src/**\n---\nUse service boundaries.\n",
  );
  await put(
    ".cursor/rules/ui.mdc",
    "---\nglobs: ui/**\n---\nKeep previews concise.\n",
  );
  await put("CLAUDE.local.md", "Local instructions.\n");
  await put(".gitignore", "ignored/\n");
  await put("ignored/AGENTS.md", "Ignored.\n");
  await put("nested/.git", "gitdir: nowhere");
  await put("nested/GEMINI.md", "Nested project.\n");
  await mkdir(join(base, "outside"));
  await writeFile(join(base, "outside", "AGENTS.md"), "Outside.");
  await symlink(
    join(base, "outside"),
    join(root, "link"),
    process.platform === "win32" ? "junction" : "dir",
  );
  const store = await instructionStore(home, root);
  expect((await store.list(true)).files.map(({ path }) => path)).toEqual(
    expect.arrayContaining([
      "AGENTS.md",
      "src/AGENTS.override.md",
      ".claude/rules/backend.md",
      ".cursor/rules/ui.mdc",
    ]),
  );
  expect((await store.list(true)).files).toHaveLength(4);
  await expect(store.read("link/AGENTS.md")).rejects.toThrow(
    /outside|unavailable/,
  );
  await expect(store.read("nested/GEMINI.md")).rejects.toThrow(
    /outside|unavailable/,
  );
  await expect(store.read("CLAUDE.local.md", true)).rejects.toThrow(
    /outside|unavailable/,
  );
  expect((await store.read("CLAUDE.local.md")).content).toContain(
    "Local instructions",
  );
});

test("reviews independent edits and rejects stale synchronization or changed managed blocks", async () => {
  const { home, root, put } = await fixture();
  await put("AGENTS.md", "# Shared\nFirst instruction.\n");
  await put("CLAUDE.md", "\uFEFF# Agent-specific notes\r\nOriginal.\r\n");
  const store = await instructionStore(home, root);
  const original = await store.read("CLAUDE.md");
  const preview = await store.preview(
    "CLAUDE.md",
    "",
    original.revision,
    "AGENTS.md",
  );
  expect(preview.diff).toContain("+First instruction.");
  await put("AGENTS.md", "# Shared\nChanged instruction.\n");
  await expect(
    store.apply("CLAUDE.md", "", original.revision, preview.token, "AGENTS.md"),
  ).rejects.toThrow(/review|fresh/i);
  const fresh = await store.preview(
    "CLAUDE.md",
    "",
    original.revision,
    "AGENTS.md",
  );
  await store.apply(
    "CLAUDE.md",
    "",
    original.revision,
    fresh.token,
    "AGENTS.md",
  );
  const raw = await readFile(join(root, "CLAUDE.md"), "utf8");
  expect(raw).toContain("\uFEFF# Agent-specific notes\r\nOriginal.\r\n");
  const current = await store.read("CLAUDE.md");
  const edit = current.content.replace(
    "Changed instruction.",
    "Manual change.",
  );
  const independent = await store.preview("CLAUDE.md", edit, current.revision);
  await store.apply("CLAUDE.md", edit, current.revision, independent.token);
  await expect(
    store.preview(
      "CLAUDE.md",
      "",
      (await store.read("CLAUDE.md")).revision,
      "AGENTS.md",
    ),
  ).rejects.toThrow(/managed block was edited/);
});

test("round-trips selected instructions through ZIP and versioned backup", async () => {
  const { base, home, root, project, put } = await fixture();
  await put("AGENTS.md", "# Team instructions\n");
  await put("CLAUDE.local.md", "Private notes.\n");
  await put(
    ".cursor/rules/project.mdc",
    "---\nalwaysApply: true\n---\n# Rule\n",
  );
  const { zip } = await createProjectArchive(root, {
    home,
    mode: "instructions",
  });
  expect(Object.keys(unzipSync(zip)).sort()).toEqual([
    ".cursor/rules/project.mdc",
    "AGENTS.md",
  ]);
  const imported = await importProjectArchive(
    home,
    "Imported instructions",
    zip,
    "instructions",
  );
  expect(await readFile(join(imported.path, "AGENTS.md"), "utf8")).toBe(
    "# Team instructions\n",
  );
  const backup = await collectBackup(
    home,
    { type: "project", project: project.id, includeInstructions: true },
    "test",
  );
  expect(backup.manifest.schema_version).toBe(4);
  expect(backup.manifest.categories).toContain("instructions");
  const destination = join(base, "restored");
  await mkdir(destination);
  const options = {
    mode: "new" as const,
    destinations: { [project.id]: destination },
  };
  const plan = await previewRestore(home, backup.archive(), options);
  expect(plan).toBeDefined();
  await applyRestore(home, backup.archive(), options, plan.token);
  expect(await readFile(join(destination, "AGENTS.md"), "utf8")).toBe(
    "# Team instructions\n",
  );
  await expect(
    readFile(join(destination, "CLAUDE.local.md")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

test("preserves UTF-16 rule encoding and restores a trashed instruction exclusively", async () => {
  const { home, root } = await fixture();
  const path = join(root, "GEMINI.md");
  await writeFile(path, Buffer.from("\uFEFF# Original\r\n", "utf16le"));
  const store = await instructionStore(home, root);
  const original = await store.read("GEMINI.md");
  const review = await store.preview(
    "GEMINI.md",
    "# Revised\n",
    original.revision,
  );
  await store.apply(
    "GEMINI.md",
    "# Revised\n",
    original.revision,
    review.token,
  );
  const bytes = await readFile(path);
  expect(bytes.toString("utf16le")).toBe("\uFEFF# Revised\r\n");
  const updated = await store.read("GEMINI.md");
  const trashed = await store.trash("GEMINI.md", updated.revision);
  await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
  const restore = await store.previewRecovery(trashed.recoveryId);
  await writeFile(path, "Replacement");
  await expect(
    store.restore(trashed.recoveryId, restore.token),
  ).rejects.toThrow(/changed/);
  await rm(path);
  await store.restore(trashed.recoveryId, restore.token);
  expect(await readFile(path)).toEqual(bytes);
});
