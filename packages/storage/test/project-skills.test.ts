import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it } from "vitest";
import { archiveBytes } from "./archive-fixture.js";
import {
  applyProjectSkills,
  changeSkillPackage,
  changeProjectSkillFolder,
  createContextStore,
  createProjectArchive,
  distributeProjectSkills,
  cleanLegacyLayout,
  importProjectArchive,
  importSkillArchive,
  initialize,
  loadWorkspace,
  manageProjectSkills,
  migrate,
  previewProjectSkills,
  projectSkills,
  readManagedSkill,
  scanProjectSkills,
  updateSkillDocument,
} from "../src/index.js";

let root: string;
let project: string;
let home: string;
let context: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "anything2context-skills-"));
  project = join(root, "project");
  home = join(root, "home");
  context = join(project, ".a2c");
  await initialize(context, "project");
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function put(path: string, bytes: string | Uint8Array) {
  const target = join(project, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

const metadata = (name: string) =>
  "---\nname: " +
  name +
  "\ndescription: Fixture package\nversion: 1.0.0\n---\nSee scripts/run.js.\n";
const merge = { mode: "merge", consolidate: true };

it("imports complete packages into an existing project and reviews rename and trash operations", async () => {
  const original = await skill(".agents/skills", "review");
  const exported = await createProjectArchive(project, { mode: "skills" });
  const destination = join(root, "other");
  await initialize(join(destination, ".a2c"), "project");
  expect(await importSkillArchive(destination, exported.zip)).toEqual({ imported: [original] });
  expect(await importSkillArchive(destination, exported.zip)).toMatchObject({
    conflicts: [{ name: "review", duplicatePath: ".agents/skills/review-copy" }],
  });
  const plan = await changeSkillPackage(destination, original, "rename", "audit");
  expect(plan).toMatchObject({ destination: ".agents/skills/audit", files: ["SKILL.md", "scripts/run.js"] });
  await expect(changeSkillPackage(destination, original, "rename", "audit", "invalid")).rejects.toMatchObject({ status: 412 });
  await changeSkillPackage(destination, original, "rename", "audit", plan.token);
  const script = await readManagedSkill(destination, ".agents/skills/audit", "scripts/run.js");
  expect(script).toMatchObject({ writable: true, text: "throw new Error('Do not execute imported scripts');" });
  const trash = await changeSkillPackage(destination, ".agents/skills/audit", "trash", undefined);
  await changeSkillPackage(destination, trash.path, "trash", undefined, trash.token);
  expect(await projectSkills(destination)).toEqual([]);
  await expect(lstat(join(destination, ".agents", "private", "skill-trash"))).resolves.toBeDefined();
  expect(await readFile(join(project, original, "SKILL.md"), "utf8")).toContain("name: review");
});

it("validates only the root manifest and edits nested text independently", async () => {
  const path = await skill(".agents/skills", "review");
  await put(path + "/examples/SKILL.md", "# Example without frontmatter");
  await put(path + "/examples/config.yaml", "example: true\n");
  await put(path + "/examples/credentials.txt", 'password = "secret-fixture-value"');
  await put(".agents/skills/broken/SKILL.md", "# Missing frontmatter");
  const inventory = await manageProjectSkills(project);
  expect(inventory.skills).toMatchObject([{ name: "review", issues: [], canActivate: false }]);
  expect(inventory.invalid.map((entry) => entry.path)).toEqual([".agents/skills/broken"]);
  for (const file of ["examples/SKILL.md", "examples/config.yaml"]) {
    const current = await readManagedSkill(project, path, file);
    expect(current).toMatchObject({ writable: true, issues: [] });
    const updated = current.text + "\n# Edited";
    const plan = await updateSkillDocument(project, path, updated, current.revision, undefined, file);
    await updateSkillDocument(project, path, updated, current.revision, plan.token!, file);
    expect(await readFile(join(project, path, file), "utf8")).toBe(updated);
  }
});

it("reviews new folders, renames complete trees, and moves removed folders to private trash", async () => {
  const path = await skill(".agents/skills", "review");
  const create = await changeProjectSkillFolder(project, path, "folder", undefined, "examples");
  await expect(lstat(join(project, path, "examples"))).rejects.toMatchObject({ code: "ENOENT" });
  await changeProjectSkillFolder(project, path, "folder", undefined, "examples", create.token);
  await put(path + "/examples/nested/notes.md", "# Notes");
  await expect(changeProjectSkillFolder(project, path, "folder", undefined, "Examples")).rejects.toMatchObject({ status: 422 });
  await expect(changeProjectSkillFolder(project, path, "folder", undefined, "../outside")).rejects.toMatchObject({ status: 422 });
  await expect(changeProjectSkillFolder(project, path, "move", "examples", "examples/nested/inside")).rejects.toMatchObject({ status: 422 });
  await expect(changeProjectSkillFolder(project, path, "remove", "SKILL.md")).rejects.toMatchObject({ status: 422 });

  const rename = await changeProjectSkillFolder(project, path, "move", "examples", "references");
  expect(rename.affected).toContain("examples/nested/notes.md");
  await put(path + "/examples/nested/notes.md", "# Updated notes");
  await expect(changeProjectSkillFolder(project, path, "move", "examples", "references", rename.token)).rejects.toMatchObject({ status: 412 });
  const fresh = await changeProjectSkillFolder(project, path, "move", "examples", "references");
  await changeProjectSkillFolder(project, path, "move", "examples", "references", fresh.token);
  const remove = await changeProjectSkillFolder(project, path, "remove", "references");
  const removed = await changeProjectSkillFolder(project, path, "remove", "references", undefined, remove.token);
  expect(await readFile(join(project, removed.backup!, "nested/notes.md"), "utf8")).toBe("# Updated notes");
  expect(await readFile(join(project, dirname(removed.backup!), "original-path.txt"), "utf8")).toBe(path + "/references\n");
  await expect(lstat(join(project, path, "references"))).rejects.toMatchObject({ code: "ENOENT" });

  const readOnly = await skill(".claude/skills", "read-only");
  await expect(changeProjectSkillFolder(project, readOnly, "folder", undefined, "examples")).rejects.toMatchObject({ status: 422 });
});

it("reviews project supporting file operations and protects the root manifest", async () => {
  const path = await skill(".agents/skills", "review");
  const resource = (operation: "file" | "move" | "remove" | "copy", from?: string, to?: string, token?: string) =>
    changeProjectSkillFolder(project, path, operation, from, to, token);
  await put(path + "/references/SKILL.md", "# Supporting notes");
  const source = "references/SKILL.md";
  await expect(resource("copy", "SKILL.md", "manifest-copy.md")).rejects.toMatchObject({ status: 422 });
  await expect(resource("file", undefined, "skill.md")).rejects.toMatchObject({ status: 422 });
  const create = await resource("file", undefined, "references/new.md");
  await resource("file", undefined, "references/new.md", create.token);
  expect(await readFile(join(project, path, "references/new.md"), "utf8")).toBe("");
  const copy = await resource("copy", source, "references/notes.md");
  await resource("copy", source, "references/notes.md", copy.token);
  await expect(resource("copy", source, "references/Notes.md")).rejects.toMatchObject({ status: 422 });
  const move = await resource("move", "references/notes.md", "notes.md");
  await resource("move", "references/notes.md", "notes.md", move.token);
  const trash = await resource("remove", "notes.md");
  const removed = await resource("remove", "notes.md", undefined, trash.token);
  expect(await readFile(join(project, removed.backup!), "utf8")).toBe("# Supporting notes");
  expect(await readFile(join(project, path, source), "utf8")).toBe("# Supporting notes");
});

it("reviews the whole ZIP before writing and keeps repeated copies under independent names", async () => {
  const existing = await skill(".agents/skills", "review");
  const incoming = metadata("review").replace("See scripts/run.js.", "Review instructions and [references](references/notes.md).");
  const archive = archiveBytes({
    [existing + "/SKILL.md"]: incoming,
    [existing + "/references/notes.md"]: "Review notes",
    ".agents/skills/new-skill/SKILL.md": metadata("new-skill"),
  });
  const preview = await importSkillArchive(project, archive);
  if (!("conflicts" in preview)) throw new Error("Expected import review");
  await expect(lstat(join(project, ".agents/skills/new-skill"))).rejects.toMatchObject({ code: "ENOENT" });
  await put(existing + "/scripts/run.js", "// External change");
  await expect(importSkillArchive(project, archive, { resolution: "duplicate", token: preview.token })).rejects.toMatchObject({ status: 412 });
  const fresh = await importSkillArchive(project, archive);
  if (!("conflicts" in fresh)) throw new Error("Expected renewed import review");
  expect(await importSkillArchive(project, archive, { resolution: "duplicate", token: fresh.token })).toEqual({
    imported: [".agents/skills/review-copy", ".agents/skills/new-skill"],
  });
  expect(await readFile(join(project, existing, "SKILL.md"), "utf8")).toBe(metadata("review"));
  expect(await readFile(join(project, ".agents/skills/review-copy/SKILL.md"), "utf8")).toBe(
    incoming.replace("name: review", "name: review-copy"),
  );
  expect(await readFile(join(project, ".agents/skills/review-copy/references/notes.md"), "utf8")).toBe("Review notes");
  const next = await importSkillArchive(project, archive);
  if (!("conflicts" in next)) throw new Error("Expected repeated import review");
  expect(next.conflicts).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "review", duplicatePath: ".agents/skills/review-copy-2" }),
  ]));
  expect(await importSkillArchive(project, archive, { resolution: "duplicate", token: next.token })).toEqual({
    imported: [".agents/skills/review-copy-2", ".agents/skills/new-skill-copy"],
  });
});

it("reserves configured activation names and occupied paths when adding duplicates", async () => {
  const review = await skill(".agents/skills", "review");
  const other = ".agents/skills/other";
  await put(other + "/notes.md", "Existing folder without a manifest");
  const config =
    "schema_version: 1\nskills:\n  review-copy:\n    enabled: true\n";
  await put(".a2c/config.yaml", config);
  const archive = archiveBytes({
    [review + "/SKILL.md"]: metadata("review"),
    [review + "/assets/empty/"]: "",
    [review + "/assets/symbols.txt"]: "🧪",
    [other + "/SKILL.md"]: metadata("other"),
  });
  const preview = await importSkillArchive(project, archive);
  if (!("conflicts" in preview)) throw new Error("Expected import review");
  expect(preview.conflicts).toMatchObject([
    { duplicatePath: review + "-copy-2" },
    { existingPaths: [other], overwriteBlocked: expect.any(String) },
  ]);
  await put(other + "/notes.md", "Changed while reviewing");
  await expect(
    importSkillArchive(project, archive, {
      resolution: "duplicate",
      token: preview.token,
    }),
  ).rejects.toMatchObject({ status: 412 });
  const fresh = await importSkillArchive(project, archive);
  if (!("conflicts" in fresh)) throw new Error("Expected fresh import review");
  expect(
    await importSkillArchive(project, archive, {
      resolution: "duplicate",
      token: fresh.token,
    }),
  ).toEqual({ imported: [review + "-copy-2", other + "-copy"] });
  expect(
    await readFile(
      join(project, review + "-copy-2/assets/symbols.txt"),
      "utf8",
    ),
  ).toBe("🧪");
  expect(await readdir(join(project, review + "-copy-2/assets/empty"))).toEqual(
    [],
  );
  expect(await readFile(join(project, ".a2c/config.yaml"), "utf8")).toBe(
    config,
  );
  expect((await manageProjectSkills(project)).skills).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "review-copy-2", active: false }),
      expect.objectContaining({ name: "other-copy", active: false }),
    ]),
  );
});

it("overwrites a reviewed complete package and backs up its original files", async () => {
  const path = await skill(".agents/skills", "review");
  const incoming = metadata("review").replace(
    "Fixture package",
    "Updated package",
  );
  const archive = archiveBytes({
    [path + "/SKILL.md"]: incoming,
    [path + "/notes.md"]: "New resource",
  });
  const preview = await importSkillArchive(project, archive);
  if (!("conflicts" in preview)) throw new Error("Expected overwrite review");
  expect(preview.conflicts).toEqual([
    expect.objectContaining({
      replacement: {
        path,
        manifestDiff: expect.stringContaining("+description: Updated package"),
        files: [
          { path: "SKILL.md", status: "changed" },
          { path: "notes.md", status: "added" },
          { path: "scripts/run.js", status: "removed" },
        ],
      },
    }),
  ]);
  expect(
    await importSkillArchive(project, archive, {
      resolution: "overwrite",
      token: preview.token,
    }),
  ).toEqual({ imported: [path] });
  expect(await readFile(join(project, path, "SKILL.md"), "utf8")).toBe(
    incoming,
  );
  await expect(
    lstat(join(project, path, "scripts/run.js")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  const backups = join(project, ".agents/private/skill-backups");
  const [batch] = await readdir(backups);
  expect(
    await readFile(join(backups, batch!, "original", "SKILL.md"), "utf8"),
  ).toBe(metadata("review"));
  expect(
    await readFile(join(backups, batch!, "original", "scripts/run.js"), "utf8"),
  ).toContain("Do not execute");
});

it("blocks overwrites for read-only, ambiguous, and pinned matches", async () => {
  const external = await skill(".claude/skills", "review");
  const canonical = ".agents/skills/review";
  const archive = archiveBytes({
    [canonical + "/SKILL.md"]: metadata("review").replace("1.0.0", "2.0.0"),
  });
  const readOnly = await importSkillArchive(project, archive);
  if (!("conflicts" in readOnly))
    throw new Error("Expected cross-source conflict");
  expect(readOnly.conflicts).toMatchObject([
    { existingPaths: [external], overwriteBlocked: expect.any(String) },
  ]);
  await expect(
    importSkillArchive(project, archive, {
      resolution: "overwrite",
      token: readOnly.token,
    }),
  ).rejects.toThrow("cannot be overwritten");

  await skill(".agents/skills", "review");
  const singleWritable = await importSkillArchive(project, archive);
  expect(singleWritable).toMatchObject({
    conflicts: [
      {
        existingPaths: [canonical, external],
        overwriteBlocked: expect.stringContaining("unambiguous"),
      },
    ],
  });
  await put(
    ".a2c/skill-sources.yaml",
    "schema_version: 1\nmode: merge\ncustom: []\nsources: [.agents/skills, .claude/skills]\n",
  );
  const ambiguous = await importSkillArchive(project, archive);
  expect(ambiguous).toMatchObject({
    conflicts: [
      {
        existingPaths: [canonical, external],
        overwriteBlocked: expect.stringContaining("unambiguous"),
      },
    ],
  });
  await rm(join(project, external), { recursive: true });
  await put(
    ".a2c/skill-sources.yaml",
    "schema_version: 1\nmode: single\ncustom: []\nsources: [.agents/skills]\n",
  );
  await put(
    ".a2c/config.yaml",
    "schema_version: 1\nskills:\n  review:\n    enabled: true\n    version: 1.0.0\n",
  );
  expect(await importSkillArchive(project, archive)).toMatchObject({
    conflicts: [{ overwriteBlocked: expect.stringContaining("version pin") }],
  });
});

async function skill(
  source: string,
  name: string,
  script = "throw new Error('Do not execute imported scripts');",
) {
  const path = source + "/" + name;
  await put(path + "/SKILL.md", metadata(name));
  await put(path + "/scripts/run.js", script);
  return path;
}

it("initializes a flat context root and only loads its context documents", async () => {
  expect(await readdir(context)).toEqual([
    ".gitignore",
    "config.yaml",
    "project.md",
  ]);
  await put(".a2c/planning/deep/notes.md", "# Private plan");
  for (const directory of [
    "profiles",
    "history",
    "snapshots",
    "skills",
    "private",
    "rules",
  ])
    await put(".a2c/" + directory + "/notes.md", "# Internal");
  expect((await createContextStore(context).list()).files).toEqual([
    "planning/deep/notes.md",
    "project.md",
  ]);
  const workspace = await loadWorkspace({ home, dir: project });
  expect(
    workspace.resolution.documents.map((document) => document.frontmatter.id),
  ).toEqual(["planning/deep/notes", "project-context"]);
});

it("scans multiple sources without writing or executing and keeps invalid packages separate", async () => {
  await skill(".claude/skills", "backend");
  await skill(".cursor/skills", "frontend");
  await skill(".clauder/skills", "custom");
  await skill(".a2c/skills", "legacy");
  await put(".cursor/skills/broken/SKILL.md", "# Invalid");
  await put(".claude/rules/not-a-skill.md", "# Rule");
  const data = await scanProjectSkills(project, [".clauder/skills"]);
  expect(data.skills.map((item) => item.name)).toEqual([
    "backend",
    "frontend",
    "custom",
  ]);
  expect(data.invalid.map((item) => item.path)).toEqual([
    ".cursor/skills/broken",
  ]);
  await expect(lstat(join(project, ".agents"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  const request = {
    mode: "single",
    sources: [".clauder/skills"],
    custom: [".clauder/skills"],
  };
  const preview = await previewProjectSkills(project, request);
  expect(preview.copies).toEqual([]);
  await applyProjectSkills(project, request, preview.token);
  await skill(".clauder/skills", "later");
  expect((await projectSkills(project)).map((item) => item.name)).toEqual([
    "custom",
    "later",
  ]);
});

it("deduplicates complete packages and preserves scripts, binary assets, empty directories and origins", async () => {
  const sources = [".claude/skills", ".cursor/skills"];
  for (const source of sources) {
    const path = await skill(source, "review");
    await put(path + "/assets/example.bin", Uint8Array.of(0, 255, 173));
    await mkdir(join(project, path, "empty"));
  }
  const preview = await previewProjectSkills(project, merge);
  expect(preview.skills.map((item) => item.status)).toEqual([
    "unique",
    "identical duplicate",
  ]);
  expect(preview.copies).toHaveLength(1);
  await applyProjectSkills(project, merge, preview.token);
  const destination = join(project, ".agents/skills/review");
  expect(await readFile(join(destination, "assets/example.bin"))).toEqual(
    Buffer.from([0, 255, 173]),
  );
  expect(await readdir(join(destination, "empty"))).toEqual([]);
  for (const source of sources) {
    expect(
      await readFile(join(project, source, "review/SKILL.md"), "utf8"),
    ).toBe(metadata("review"));
    expect(
      await readFile(join(project, source, "review/scripts/run.js"), "utf8"),
    ).toBe(await readFile(join(destination, "scripts/run.js"), "utf8"));
  }
  const next = await previewProjectSkills(project, merge);
  expect(next.copies).toEqual([]);
  expect((await previewProjectSkills(project, merge)).token).toBe(next.token);
  const policy = await readFile(join(context, "skill-sources.yaml"), "utf8");
  expect(policy).toContain(".claude/skills/review");
  expect(policy).toContain(".cursor/skills/review");
});

it("requires a conflict decision, rejects stale approvals and backs up reviewed replacements", async () => {
  const existing = await skill(".agents/skills", "review", "// original");
  const incoming = await skill(
    ".cursor/skills",
    "review",
    "// different resource",
  );
  const first = await previewProjectSkills(project, merge);
  expect(first.conflicts).toEqual([
    { name: "review", existing, candidates: [existing, incoming] },
  ]);
  await expect(applyProjectSkills(project, merge, first.token)).rejects.toThrow(
    /resolve every/i,
  );
  const request = { ...merge, choices: { review: incoming } };
  const reviewed = await previewProjectSkills(project, request);
  expect(reviewed.copies[0]?.existing).toContain("scripts/run.js");
  await put(existing + "/scripts/run.js", "// externally changed");
  await expect(
    applyProjectSkills(project, request, reviewed.token),
  ).rejects.toMatchObject({ status: 412 });
  expect(
    await readFile(join(project, existing, "scripts/run.js"), "utf8"),
  ).toBe("// externally changed");
  await applyProjectSkills(
    project,
    request,
    (await previewProjectSkills(project, request)).token,
  );
  expect(
    await readFile(join(project, existing, "scripts/run.js"), "utf8"),
  ).toBe("// different resource");
  const backups = join(project, ".agents/private/skill-backups");
  const [backup] = await readdir(backups);
  expect(
    await readFile(join(backups, backup!, "review/scripts/run.js"), "utf8"),
  ).toBe("// externally changed");
  expect(
    await readFile(join(project, incoming, "scripts/run.js"), "utf8"),
  ).toBe("// different resource");
});

it("keeps both versions under an explicitly approved identity and supports skipping skills", async () => {
  const existing = await skill(".agents/skills", "review", "// original");
  const incoming = await skill(".cursor/skills", "review", "// variant");
  const rename = {
    ...merge,
    choices: { review: "keep" },
    renames: { [incoming]: "review-alt" },
  };
  await applyProjectSkills(
    project,
    rename,
    (await previewProjectSkills(project, rename)).token,
  );
  expect((await projectSkills(project)).map((item) => item.name)).toEqual([
    "review",
    "review-alt",
  ]);
  expect(
    await readFile(join(project, existing, "scripts/run.js"), "utf8"),
  ).toBe("// original");
  const skip = { mode: "skip" };
  await applyProjectSkills(
    project,
    skip,
    (await previewProjectSkills(project, skip)).token,
  );
  expect(await projectSkills(project)).toEqual([]);
  expect(
    await readFile(join(project, incoming, "scripts/run.js"), "utf8"),
  ).toBe("// variant");
});

it("exports independent modes and imports a complete combined ZIP", async () => {
  await skill(".agents/skills", "review");
  await mkdir(join(project, ".agents/skills/review/empty"));
  await put(".agents/skills/review/assets/logo.bin", Uint8Array.of(255, 1, 0));
  await put(".a2c/private-note.md", "# Private");
  await put(
    ".a2c/leak.md",
    '---\nvisibility: shared\n---\napi_key: "secret-fixture-value"',
  );
  const contextZip = await createProjectArchive(project, { mode: "context" });
  expect(Object.keys(unzipSync(contextZip.zip))).toEqual([
    ".a2c/config.yaml",
    ".a2c/project.md",
  ]);
  const skillsZip = await createProjectArchive(project, { mode: "skills" });
  expect(
    Object.keys(unzipSync(skillsZip.zip)).every((path) =>
      path.startsWith(".agents/skills/review/"),
    ),
  ).toBe(true);
  const combined = await createProjectArchive(project, {
    mode: "both",
    includePrivate: true,
  });
  const entries = unzipSync(combined.zip);
  expect(entries[".a2c/private-note.md"]).toBeDefined();
  expect(entries[".a2c/leak.md"]).toBeUndefined();
  expect(entries[".agents/skills/review/scripts/run.js"]).toBeDefined();
  const restored = await importProjectArchive(
    home,
    "Restored",
    combined.zip,
    "both",
  );
  expect(
    await readFile(
      join(restored.path, ".agents/skills/review/assets/logo.bin"),
    ),
  ).toEqual(Buffer.from([255, 1, 0]));
  expect(
    await readdir(join(restored.path, ".agents/skills/review/empty")),
  ).toEqual([]);
  expect(await readFile(join(restored.path, ".a2c/project.md"))).toEqual(
    await readFile(join(context, "project.md")),
  );
});

it("rejects out-of-scope sources, junctions, and credential-bearing packages", async () => {
  await skill(".claude/skills", "linked");
  await symlink(
    root,
    join(project, ".claude/skills/linked/outside"),
    "junction",
  );
  await skill(".cursor/skills", "vault-review");
  await put(
    ".cursor/skills/vault-review/scripts/credentials.txt",
    'password = "secret-fixture-value"',
  );
  await expect(
    scanProjectSkills(project, ["../outside"]),
  ).rejects.toMatchObject({ status: 422 });
  expect(
    (await scanProjectSkills(project)).invalid.map((item) => item.path),
  ).toContain(".claude/skills/linked");
  await expect(previewProjectSkills(project, merge)).rejects.toThrow(
    /possible secret/i,
  );
});

it("migrates context and complete legacy packages once while retaining source bytes", async () => {
  await put(".a2c/context/planning/note.md", "# Legacy note");
  await skill(".a2c/context/skills", "review");
  const preview = await migrate(context);
  expect(preview.files[0]?.destination).toBe(join(context, "planning/note.md"));
  expect(preview.skills?.copies[0]?.destination).toBe(".agents/skills/review");
  await migrate(context, true, preview.token);
  expect(
    await readFile(join(context, "context/planning/note.md"), "utf8"),
  ).toBe("# Legacy note");
  expect(
    await readFile(join(project, ".agents/skills/review/SKILL.md"), "utf8"),
  ).toBe(metadata("review"));
  expect((await migrate(context)).files).toEqual([]);
  expect(
    (await loadWorkspace({ home, dir: project })).resolution.documents.map(
      (document) => document.frontmatter.id,
    ),
  ).toEqual(["planning/note", "project-context"]);
  expect((await projectSkills(project)).map((item) => item.name)).toEqual([
    "review",
  ]);
});

it("distributes selected packages to a separate project after reviewing destination paths", async () => {
  const destination = join(root, "destination");
  await mkdir(destination);
  const path = await skill(".agents/skills", "review");
  const preview = await distributeProjectSkills(project, destination);
  expect(preview.copies[0]?.destination).toBe(
    join(destination, ".agents/skills/review"),
  );
  expect(preview.copies[0]?.files).toContain("scripts/run.js");
  await put(path + "/scripts/run.js", "// Changed after review");
  await expect(
    distributeProjectSkills(project, destination, false, preview.token),
  ).rejects.toMatchObject({ status: 412 });
  const updated = await distributeProjectSkills(project, destination);
  await distributeProjectSkills(project, destination, false, updated.token);
  expect(
    await readFile(
      join(destination, ".agents/skills/review/scripts/run.js"),
      "utf8",
    ),
  ).toBe("// Changed after review");
  expect((await distributeProjectSkills(project, destination)).copies).toEqual(
    [],
  );
  await expect(lstat(join(destination, ".a2c"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("moves reviewed legacy directories to Trash only after migration", async () => {
  await put(".a2c/context/note.md", "# Legacy");
  await expect(cleanLegacyLayout(context)).rejects.toMatchObject({
    status: 422,
  });
  const migration = await migrate(context);
  await migrate(context, true, migration.token);
  const preview = await cleanLegacyLayout(context);
  expect(preview.sources).toEqual([join(context, "context")]);
  expect(await readFile(join(context, "context/note.md"), "utf8")).toBe(
    "# Legacy",
  );
  await cleanLegacyLayout(context, preview.token);
  expect((await cleanLegacyLayout(context)).sources).toEqual([]);
  expect(await readFile(join(context, "note.md"), "utf8")).toBe("# Legacy");
  const trash = join(context, "private/trash");
  const [batch] = await readdir(trash);
  expect(await readFile(join(trash, batch!, "context/note.md"), "utf8")).toBe(
    "# Legacy",
  );
});

it("loads an explicitly configured global skill source only in global scope", async () => {
  const globalSkills = join(root, "global-agent-skills");
  const folder = join(globalSkills, "review");
  await initialize(home, "global");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "SKILL.md"), metadata("review"));
  await writeFile(
    join(home, "config.yaml"),
    "schema_version: 1\nsettings:\n  skill_source: " +
      JSON.stringify(globalSkills) +
      "\n",
  );
  expect(
    (await loadWorkspace({ home, global: true })).skills.map(
      (item) => item.name,
    ),
  ).toEqual(["review"]);
  expect((await loadWorkspace({ home, dir: project })).skills).toEqual([]);
  await expect(lstat(join(home, "skills"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});
