import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { writeFileAtomic } from "../src/filesystem/file-operations.js";
import {
  applyRestore,
  collectBackup,
  createProjectArchive,
  inspectBackup,
  previewRestore,
  projectRecords,
  recoverRestore,
  registerProject,
} from "../src/index.js";

let root: string;
let home: string;
let source: string;
let destination: string;
let projectId: string;
vi.mock(import("../src/filesystem/file-operations.js"), async (original) => {
  const files = await original();
  return { ...files, writeFileAtomic: vi.fn(files.writeFileAtomic) };
});
const config =
  "schema_version = 1\r\ninherit_global = false # preserve TOML\r\nsettings = {}\r\nskills = {}\r\n";
const legacyConfig = "schema_version: 1\ninherit_global: false\nsettings: {}\nskills: {}\n";
const skill =
  "---\nname: lint-guide\ndescription: Local reference\n---\n# Lint guide\n";
const context = (
  scope: string,
  text: string,
  id = "guide",
  visibility = "shared",
) =>
  "---\r\nid: " +
  id +
  "\r\ntype: context\r\nscope: " +
  scope +
  "\r\nvisibility: " +
  visibility +
  "\r\nschema_version: 1\r\nupdated_at: 2026-12-01\r\n---\r\n" +
  text;

async function put(path: string, data: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "anything2context-backup-")));
  home = join(root, "source-home");
  source = join(root, "repos", "one");
  destination = join(root, "elsewhere", "one");
  await mkdir(destination, { recursive: true });
  await put(join(source, ".a2c", "config.toml"), config);
  await put(
    join(source, ".a2c", "è¨­è¨ˆ.md"),
    context("project", "# CafÃ©\r\n"),
  );
  await put(
    join(source, ".a2c", "private-note.md"),
    context("project", "private note", "note", "private"),
  );
  await put(join(source, ".agents", "skills", "lint-guide", "SKILL.md"), skill);
  await put(
    join(source, ".agents", "skills", "lint-guide", "scripts", "check.sh"),
    "printf skill-script",
  );
  await put(
    join(source, ".agents", "skills", "lint-guide", "assets", "æ¨¡æ§˜.bin"),
    new Uint8Array([0, 255, 4, 10]),
  );
  await mkdir(join(source, ".agents", "skills", "lint-guide", "empty"), {
    recursive: true,
  });
  await mkdir(join(source, ".a2c", "empty"), { recursive: true });
  await put(join(source, "README.md"), "Repository source");
  await registerProject(home, source);
  projectId = (await projectRecords(home))[0]!.id;
});

afterEach(() => rm(root, { recursive: true, force: true }));

it("omits a TOML configuration containing an escaped credential", async () => {
  await put(join(source, ".a2c", "config.toml"),
    'schema_version = 1\n[settings]\nvalue = "\\u0073k-proj-' + "a".repeat(40) + '"\n');
  const { archive } = await collectBackup(home, { type: "project", project: projectId }, "test");
  const backup = inspectBackup(archive());
  const path = "projects/" + projectId + "/config.toml";
  expect(backup.manifest.omitted_paths).toContain(path);
  expect(backup.files.has(path)).toBe(false);
});

it("round-trips project bytes, Unicode, skill assets and pinned blocks through an explicit mapping", async () => {
  const linked = context("project", "# References\n", "linked").replace(
    "\r\n---\r\n",
    '\r\nincludes: ["review@1.2.3"]\r\n---\r\n',
  );
  await put(join(source, ".a2c", "linked.md"), linked);
  const block = context("global", "# Review\n", "review").replace(
    "\r\n---\r\n",
    "\r\nname: Review\r\nversion: 1.2.3\r\ntags: []\r\n---\r\n",
  );
  await put(join(home, "blocks", "review", "1.2.3.md"), block);
  const { archive } = await collectBackup(
    home,
    { type: "project", project: projectId, includeDependencies: true },
    "0.4.0",
  );
  const zip = archive();
  const inspected = inspectBackup(zip);
  expect(inspected.manifest.dependencies).toEqual([
    { project: projectId, pin: "review@1.2.3", status: "included" },
  ]);
  const target = join(root, "target-home");
  const options = {
    mode: "new",
    destinations: { [projectId]: destination },
  } as const;
  const review = await previewRestore(target, zip, options);
  expect(review.canApply).toBe(true);
  await expect(
    readFile(join(destination, ".a2c", "è¨­è¨ˆ.md")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(
    (await applyRestore(target, zip, options, review.token)).written,
  ).toBeGreaterThan(4);
  expect(
    await readFile(join(destination, ".a2c", "è¨­è¨ˆ.md"), "utf8"),
  ).toBe(context("project", "# CafÃ©\r\n"));
  expect(
    await readFile(join(destination, ".a2c", "config.toml"), "utf8"),
  ).toBe(config);
  expect(
    await readFile(join(target, "blocks", "review", "1.2.3.md"), "utf8"),
  ).toBe(block);
  expect(
    await readFile(
      join(
        destination,
        ".agents",
        "skills",
        "lint-guide",
        "assets",
        "æ¨¡æ§˜.bin",
      ),
    ),
  ).toEqual(Buffer.from([0, 255, 4, 10]));
  expect(
    await readFile(
      join(
        destination,
        ".agents",
        "skills",
        "lint-guide",
        "scripts",
        "check.sh",
      ),
      "utf8",
    ),
  ).toBe("printf skill-script");
  expect(inspected.manifest.directories).toEqual(
    expect.arrayContaining([
      "projects/" + projectId + "/empty",
      "projects/" + projectId + "/skills/lint-guide/empty",
    ]),
  );
  expect(
    await readdir(
      join(destination, ".agents", "skills", "lint-guide", "empty"),
    ),
  ).toEqual([]);
  expect(await readdir(join(destination, ".a2c", "empty"))).toEqual([]);
  expect((await projectRecords(target))[0]).toMatchObject({
    id: projectId,
    path: destination,
    available: true,
  });
  expect(
    inspected.manifest.files.some(({ path }) =>
      /README/.test(path),
    ),
  ).toBe(false);
  expect(inspected.files.has("projects/" + projectId + "/private-note.md")).toBe(true);
});

it("backs up registered projects outside home, keeps auth state, strips environment bindings and preserves existing repository files", async () => {
  const other = join(root, "repos", "two");
  await put(join(other, ".a2c", "two.md"), context("project", "Second"));
  await registerProject(home, other);
  await put(join(home, "global.md"), context("global", "Global"));
  await put(
    join(home, "private", "dashboard-auth", "auth.json"),
    '{"password":"local auth state"}',
  );
  await put(
    join(home, "ai", "providers.yaml"),
    "schema_version: 1\nsettings:\n  ai:\n    policy: trusted\n    provider: test\n    trusted: [test]\n    providers:\n      test:\n        endpoint: https://provider.example/\n        credential_env: MIGRATION_TEST_KEY\n",
  );
  await put(
    join(home, "ai", "credentials.json"),
    '{"api_key":"credential material"}',
  );
  await put(join(home, "skills", "lint-guide", "SKILL.md"), skill);
  const zip = (
    await collectBackup(home, { type: "full" }, "0.4.0")
  ).archive();
  const inspected = inspectBackup(zip);
  expect(inspected.manifest.projects).toHaveLength(2);
  expect(inspected.manifest.schema_version).toBe(3);
  expect(inspected.manifest).not.toHaveProperty("includes_private");
  const provider = Buffer.from(
    inspected.files.get("global/ai/providers.toml")!,
  ).toString();
  expect(provider).toContain("policy = \"ask\"");
  expect(provider).not.toMatch(/credential_env|trusted:/);
  expect(
    [...inspected.files.keys()].some((path) =>
      /auth\.json|credentials\.json/.test(path),
    ),
  ).toBe(false);
  const target = join(root, "target");
  const auth = join(target, "private", "dashboard-auth", "auth.json");
  await put(auth, "destination auth");
  await put(join(destination, "README.md"), "Destination source");
  const otherId = inspected.manifest.projects.find(
    (row) => row.id !== projectId,
  )!.id;
  const options = {
    mode: "fresh",
    destinations: { [projectId]: destination, [otherId]: null },
  } as const;
  const review = await previewRestore(target, zip, options);
  expect(review.canApply).toBe(true);
  await applyRestore(target, zip, options, review.token);
  expect(await readFile(auth, "utf8")).toBe("destination auth");
  expect(await readFile(join(destination, "README.md"), "utf8")).toBe(
    "Destination source",
  );
  expect(await readFile(join(target, "global.md"), "utf8")).toContain("Global");
  expect(
    await readFile(join(target, "skills", "lint-guide", "SKILL.md"), "utf8"),
  ).toBe(skill);
  expect(
    await readFile(
      join(review.mappings[otherId]!.root, ".a2c", "two.md"),
      "utf8",
    ),
  ).toContain("Second");
  expect(await projectRecords(target)).toHaveLength(1);
});

it("keeps enhancement history opt-in and restores older backup manifests", async () => {
  const history = JSON.stringify({ schema_version: 1, enabled: true, entries: [] });
  await put(join(home, "ai-history-" + projectId + ".json"), history);
  const historyPath = "projects/" + projectId + "/enhancement-history.json";
  const ordinary = (await collectBackup(home, { type: "full" }, "0.4.0")).archive();
  expect(inspectBackup(ordinary).files.has(historyPath)).toBe(false);
  const withHistory = (await collectBackup(home, {
    type: "full", includeEnhancementHistory: true,
  }, "0.4.0")).archive();
  expect(Buffer.from(inspectBackup(withHistory).files.get(historyPath)!).toString()).toBe(history);

  const v1Entries = unzipSync(ordinary);
  const manifest = inspectBackup(ordinary).manifest;
  const oldOmission = "projects/" + projectId + "/private-note.md";
  delete v1Entries[oldOmission];
  v1Entries["manifest.json"] = Buffer.from(JSON.stringify({
    ...manifest,
    schema_version: 1,
    compatibility: "anything2context-backup/1",
    includes_private: false,
    files: manifest.files.filter(({ path }) => path !== oldOmission),
  }));
  const v1 = zipSync(v1Entries, { level: 0 });
  expect(inspectBackup(v1).manifest.schema_version).toBe(1);
  const target = join(root, "legacy-target");
  const protectedPath = join(target, "local.md");
  await put(protectedPath, context("global", "Omitted legacy file", "local", "private"));
  const options = { mode: "replace", destinations: { [projectId]: destination } } as const;
  const preview = await previewRestore(target, v1, options);
  expect(preview.files.some(({ name }) => name === "global/local.md")).toBe(false);
  expect(await readFile(protectedPath, "utf8")).toContain("Omitted legacy file");
});

it("reports unavailable projects and requires explicit consent for a partial backup", async () => {
  const missing = join(root, "missing");
  await put(join(missing, ".a2c", "config.toml"), config);
  await registerProject(home, missing);
  await rm(join(missing, ".a2c", "config.toml"));
  await rm(missing, { recursive: true });
  const blocked = await collectBackup(home, { type: "full" }, "0.4.0");
  expect(blocked.manifest.unavailable).toHaveLength(1);
  expect(() => blocked.archive()).toThrow(/partial/i);
  const allowed = await collectBackup(
    home,
    { type: "full", allowPartial: true },
    "0.4.0",
  );
  expect(inspectBackup(allowed.archive()).manifest.complete).toBe(false);
});

it("requires a conflict decision, rejects stale reviews, and keeps a pre-restore snapshot", async () => {
  const target = join(root, "target-home");
  const existing = join(destination, ".a2c", "è¨­è¨ˆ.md");
  await put(existing, context("project", "Existing content"));
  await registerProject(target, destination);
  const zip = (
    await collectBackup(home, { type: "project", project: projectId }, "0.4.0")
  ).archive();
  const merge = {
    mode: "merge",
    destinations: { [projectId]: destination },
  } as const;
  const first = await previewRestore(target, zip, merge);
  expect(first.canApply).toBe(false);
  expect(
    first.files.find((file) => file.action === "conflict")?.diff,
  ).toContain("Existing content");
  await expect(applyRestore(target, zip, merge, first.token)).rejects.toThrow(
    /conflicts/i,
  );
  const replace = { ...merge, mode: "replace" } as const;
  const next = await previewRestore(target, zip, replace);
  await put(existing, context("project", "Concurrent edit"));
  await expect(
    applyRestore(target, zip, replace, next.token),
  ).rejects.toMatchObject({ status: 412 });
  const final = await previewRestore(target, zip, replace);
  const result = await applyRestore(target, zip, replace, final.token);
  const snapshot = join(target, "private", "restore", result.snapshot!);
  const journal = JSON.parse(
    await readFile(join(snapshot, "journal.json"), "utf8"),
  );
  expect(journal.state).toBe("committed");
  const index = journal.files.findIndex((file: { name: string }) =>
    file.name.endsWith("è¨­è¨ˆ.md"),
  );
  expect(await readFile(join(snapshot, "before-" + index), "utf8")).toContain(
    "Concurrent edit",
  );
});

it("recovers a pending snapshot without overwriting a later independent edit", async () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const file = "config.toml";
  const snapshot = join(home, "private", "restore", id);
  const digest = (bytes: string) =>
    createHash("sha256").update(bytes).digest("hex");
  await put(
    join(snapshot, "journal.json"),
    JSON.stringify({
      schema_version: 1,
      state: "pending",
      files: [
        {
          root: home,
          name: file,
          before: { sha256: digest(config), mode: 0o600, mtime: 0 },
          after: { sha256: digest("after"), mode: 0o600, mtime: 0 },
        },
      ],
    }),
  );
  await put(join(snapshot, "before-0"), config);
  await put(join(home, file), "independent");
  await expect(recoverRestore(home, id)).rejects.toMatchObject({ status: 412 });
  expect(await readFile(join(home, file), "utf8")).toBe("independent");
  await put(join(home, file), "after");
  await expect(recoverRestore(home, id)).resolves.toMatchObject({
    recovered: true,
  });
  expect(await readFile(join(home, file), "utf8")).toBe(config);
});

it("rolls back writes completed before a later write fails", async () => {
  const zip = (
    await collectBackup(home, { type: "project", project: projectId }, "0.4.0")
  ).archive();
  const target = join(root, "target-home");
  const options = {
    mode: "new",
    destinations: { [projectId]: destination },
  } as const;
  const review = await previewRestore(target, zip, options);
  const atomic = vi.mocked(writeFileAtomic);
  const original = atomic.getMockImplementation()!;
  const failure = join(destination, ".a2c", "config.toml");
  atomic.mockImplementation(async (path, ...args) => {
    if (path === failure) throw new Error("Simulated write failure");
    return original(path, ...args);
  });
  try {
    await expect(
      applyRestore(target, zip, options, review.token),
    ).rejects.toThrow("Simulated write failure");
  } finally {
    atomic.mockImplementation(original);
  }
  await expect(
    readFile(join(destination, ".a2c", "è¨­è¨ˆ.md")),
  ).rejects.toMatchObject({ code: "ENOENT" });
  expect(await projectRecords(target)).toEqual([]);
  const [snapshot] = await readdir(join(target, "private", "restore"));
  const journal = JSON.parse(
    await readFile(
      join(target, "private", "restore", snapshot!, "journal.json"),
      "utf8",
    ),
  );
  expect(journal.state).toBe("rolled-back");
});

it("checks ZIP scope, archive contents and link-free destinations before writing", async () => {
  const zip = (
    await collectBackup(home, { type: "project", project: projectId }, "0.4.0")
  ).archive();
  const raw = unzipSync(zip);
  const manifest = JSON.parse(Buffer.from(raw["manifest.json"]!).toString());
  manifest.files[0].bytes = 16 * 1024 * 1024 + 1;
  expect(() =>
    inspectBackup(
      zipSync(
        { ...raw, "manifest.json": Buffer.from(JSON.stringify(manifest)) },
        { level: 0 },
      ),
    ),
  ).toThrow(/exceeds/i);
  const path = Object.keys(raw).find((name) => name.endsWith("è¨­è¨ˆ.md"))!;
  raw[path]![0] = raw[path]![0]! ^ 1;
  expect(() => inspectBackup(zipSync(raw, { level: 0 }))).toThrow(/checksum/i);
  expect(() =>
    inspectBackup(
      zipSync(
        { ...raw, "../outside.md": Buffer.from("fixture") },
        { level: 0 },
      ),
    ),
  ).toThrow(/entry/i);
  expect(() =>
    inspectBackup(
      zipSync(
        { "manifest.json": Buffer.from('{"schema_version":99}') },
        { level: 0 },
      ),
    ),
  ).toThrow(/schema version/i);
  const target = join(root, "target-home");
  await symlink(source, join(destination, ".a2c"), "junction");
  await expect(
    previewRestore(target, zip, {
      mode: "new",
      destinations: { [projectId]: destination },
    }),
  ).rejects.toThrow(/links/i);
  const legacy = await createProjectArchive(source, { mode: "both" });
  expect(inspectBackup(legacy.zip).legacy).toBe(true);
});

it("previews full-installation merge and replaces only the reviewed portable files", async () => {
  const target = join(root, "target");
  const original = join(target, "global.md");
  const obsolete = join(target, "obsolete.md");
  const privateDoc = join(target, "local-note.md");
  const unmanaged = join(target, "runtime-settings.json");
  await put(join(home, "global.md"), context("global", "Incoming global"));
  await put(original, context("global", "Original global"));
  await put(obsolete, context("global", "Old", "old"));
  await put(
    privateDoc,
    context("global", "Local private", "private", "private"),
  );
  await put(unmanaged, '{"arbitrary":true}');
  await put(join(destination, ".a2c", "config.toml"), config);
  const oldProfile = join(destination, ".a2c", "profile.local.yaml");
  const newProfile = join(destination, ".a2c", "profile.local.toml");
  await put(oldProfile, "schema_version: 1\nprofile: deployment\n");
  await put(newProfile, 'schema_version = 1\nprofile = "testing"\n');
  await registerProject(target, destination);
  const targetProject = (await projectRecords(target))[0]!.id;
  const zip = (await collectBackup(home, { type: "full" }, "0.4.0")).archive();
  const destinations = { [projectId]: destination };
  const merge = { mode: "merge", destinations } as const;
  expect((await previewRestore(target, zip, merge)).files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "global/global.md", action: "conflict" }),
    ]),
  );
  const keep = { ...merge, conflicts: { "global/global.md": "keep" } } as const;
  const reviewedMerge = await previewRestore(target, zip, keep);
  expect(reviewedMerge.canApply).toBe(true);
  await applyRestore(target, zip, keep, reviewedMerge.token);
  expect(await readFile(original, "utf8")).toContain("Original global");
  expect((await projectRecords(target))[0]!.id).toBe(targetProject);

  const replace = { ...merge, mode: "replace" } as const;
  const reviewedReplace = await previewRestore(target, zip, replace);
  expect(reviewedReplace.files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "global/obsolete.md", action: "delete" }),
      expect.objectContaining({ name: "global/global.md", action: "update" }),
    ]),
  );
  await applyRestore(target, zip, replace, reviewedReplace.token);
  await expect(readFile(obsolete, "utf8")).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect(await readFile(original, "utf8")).toContain("Incoming global");
  await expect(readFile(privateDoc, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(unmanaged, "utf8")).toBe('{"arbitrary":true}');
  await expect(readFile(oldProfile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  await expect(readFile(newProfile, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
});

it("can import a second copy without changing the existing project identity", async () => {
  const zip = (
    await collectBackup(home, { type: "project", project: projectId }, "0.4.0")
  ).archive();
  const options = {
    mode: "new",
    destinations: { [projectId]: destination },
  } as const;
  const review = await previewRestore(home, zip, options);
  expect(review.mappings[projectId]!.id).not.toBe(projectId);
  await applyRestore(home, zip, options, review.token);
  expect(await projectRecords(home)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: projectId, path: source }),
      expect.objectContaining({
        id: review.mappings[projectId]!.id,
        path: destination,
      }),
    ]),
  );
});

it("carries managed skills even when the project's source policy skips skill discovery", async () => {
  await put(
    join(source, ".a2c", "skill-sources.yaml"),
    "schema_version: 1\nmode: skip\n",
  );
  const zip = (
    await collectBackup(home, { type: "project", project: projectId }, "0.4.0")
  ).archive();
  const inspected = inspectBackup(zip);
  expect(
    inspected.files.has(
      "projects/" + projectId + "/skills/lint-guide/SKILL.md",
    ),
  ).toBe(true);
  expect(
    Buffer.from(
      inspected.files.get("projects/" + projectId + "/skill-sources.toml")!,
    ).toString(),
  ).toContain('mode = "skip"');
});

it.each([1, 2])("restores a version %s YAML backup to TOML and accepts legacy resource ZIPs", async (version) => {
  const { archive } = await collectBackup(home, { type: "project", project: projectId }, "0.4.0");
  const files = unzipSync(archive());
  const name = "manifest.json";
  const manifest = JSON.parse(Buffer.from(files[name]!).toString("utf8"));
  expect(manifest.format).toBe("anything2context-backup");
  const entry = manifest.files.find((file: { path: string }) => file.path.endsWith("/config.toml"));
  delete files[entry.path];
  entry.path = entry.path.replace(/\.toml$/, ".yaml");
  files[entry.path] = Buffer.from(legacyConfig);
  entry.bytes = Buffer.byteLength(legacyConfig);
  entry.sha256 = createHash("sha256").update(legacyConfig).digest("hex");
  if (version === 1) {
    manifest.format = "contextant-backup";
    manifest.includes_private = true;
  }
  manifest.schema_version = version;
  manifest.compatibility = manifest.format + "/" + version;
  files[name] = Buffer.from(JSON.stringify(manifest));
  const legacy = zipSync(files, { level: 0 });
  expect(inspectBackup(legacy).manifest.schema_version).toBe(version);
  const plan = { mode: "new" as const, destinations: { [projectId]: destination } };
  const preview = await previewRestore(home, legacy, plan);
  await applyRestore(home, legacy, plan, preview.token);
  expect(await readFile(join(destination, ".a2c", "config.toml"), "utf8")).toContain("inherit_global = false");
  expect(await readFile(join(destination, ".agents", "skills", "lint-guide", "SKILL.md"), "utf8")).toBe(skill);

  const resources = zipSync({ ".contextant/config.yaml": Buffer.from(legacyConfig) });
  expect(inspectBackup(resources).manifest.files[0]?.path).toBe("projects/legacy/config.toml");
  expect(() => inspectBackup(zipSync({
    ".a2c/config.toml": Buffer.from(config),
    ".a2c/config.yaml": Buffer.from(legacyConfig),
  }))).toThrow();
});
