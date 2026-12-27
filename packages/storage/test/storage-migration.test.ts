import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  contextEnvironment,
  createDashboardAuthStore,
  loadWorkspace,
  migrateContextDirectory,
  projectContextHome,
  projectRecords,
  registerProject,
  resolveContextHome,
  verifyDashboardPassword,
} from "../src/index.js";
import { exists } from "../src/filesystem/paths.js";

let base: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "a2c-storage-migration-"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(base, { recursive: true, force: true });
});

async function put(path: string, data: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { mode: 0o600 });
}

it("prefers A2C overrides and uses legacy storage until a new root exists", async () => {
  vi.stubEnv("A2C_HOME", undefined);
  vi.stubEnv("CONTEXTANT_HOME", join(base, "legacy"));
  expect(resolveContextHome()).toBe(join(base, "legacy"));
  vi.stubEnv("A2C_HOME", join(base, "current"));
  expect(resolveContextHome()).toBe(join(base, "current"));
  expect(resolveContextHome(base)).toBe(base);
  expect(contextEnvironment("BIND", { CONTEXTANT_BIND: "192.0.2.1" })).toBe(
    "192.0.2.1",
  );
  expect(
    contextEnvironment("BIND", {
      A2C_BIND: "127.0.0.1",
      CONTEXTANT_BIND: "192.0.2.1",
    }),
  ).toBe("127.0.0.1");

  expect(projectContextHome(base)).toBe(join(base, ".a2c"));
  expect(await migrateContextDirectory(base, "project")).toMatchObject({
    status: "missing",
  });
  await mkdir(join(base, ".contextant"));
  expect(projectContextHome(base)).toBe(join(base, ".contextant"));
  await mkdir(join(base, ".a2c"));
  expect(projectContextHome(base)).toBe(join(base, ".a2c"));
  await rm(join(base, ".contextant"), { recursive: true });
  expect(await migrateContextDirectory(base, "project")).toMatchObject({
    status: "current-only",
  });
});

it("copies project Markdown, policy and trash while keeping agent packages in place", async () => {
  const legacy = join(base, ".contextant");
  const current = join(base, ".a2c");
  const home = join(base, "global");
  const skill = join(base, ".agents", "skills", "review", "SKILL.md");
  const manifest =
    "---\nname: review\ndescription: Review notes\n---\n# Review";
  await put(join(legacy, "project.md"), "# Context\r\n");
  await put(join(legacy, "private", "trash", "note.md"), "old draft");
  await put(
    join(legacy, "skill-sources.yaml"),
    "schema_version: 1\nmode: single\nsources: [.agents/skills]\n",
  );
  await put(skill, manifest);
  const before = await loadWorkspace({ dir: base, home });
  const preview = await migrateContextDirectory(base, "project");
  expect(preview).toMatchObject({ status: "ready", files: 3 });
  expect(await exists(current)).toBe(false);

  await expect(
    migrateContextDirectory(base, "project", preview.token),
  ).resolves.toMatchObject({ status: "copied" });
  await expect(
    migrateContextDirectory(base, "project", preview.token),
  ).resolves.toMatchObject({ status: "already-copied" });
  expect((await loadWorkspace({ dir: base, home })).skills).toEqual(
    before.skills,
  );
  expect(await readFile(join(current, "project.md"), "utf8")).toBe(
    "# Context\r\n",
  );
  expect(
    await readFile(join(current, "private", "trash", "note.md"), "utf8"),
  ).toBe("old draft");
  expect(await readFile(skill, "utf8")).toBe(manifest);
  expect(await exists(join(current, "skills"))).toBe(false);
  expect(await readFile(join(legacy, "project.md"), "utf8")).toBe(
    "# Context\r\n",
  );
}, 20_000);

it("preserves global project IDs and dashboard password state, including managed imports", async () => {
  const legacy = join(base, ".contextant");
  const current = join(base, ".a2c");
  const project = join(legacy, "imported-projects", "project");
  await put(join(project, ".a2c", "project.md"), "Local project");
  await registerProject(legacy, project);
  const [record] = await projectRecords(legacy);
  const auth = createDashboardAuthStore(legacy);
  const password = "long test password";
  await auth.setPassword(await auth.read(), password);
  const preview = await migrateContextDirectory(base, "global");
  await migrateContextDirectory(base, "global", preview.token);
  const [migrated] = await projectRecords(current);
  expect(migrated).toMatchObject({
    id: record!.id,
    path: await realpath(join(current, "imported-projects", "project")),
    available: true,
  });
  expect(
    await verifyDashboardPassword(
      await createDashboardAuthStore(current).read(),
      password,
    ),
  ).toBe(true);
}, 25_000);

it("rejects obsolete reviews and differing destinations, and can retry after an interruption", async () => {
  const legacy = join(base, ".contextant");
  const current = join(base, ".a2c");
  await put(join(legacy, "project.md"), "First");
  const stale = await migrateContextDirectory(base, "project");
  await put(join(legacy, "project.md"), "Second");
  await expect(
    migrateContextDirectory(base, "project", stale.token),
  ).rejects.toThrow("changed since preview");
  expect(await exists(current)).toBe(false);

  await put(join(current, "project.md"), "Independent change");
  expect(await migrateContextDirectory(base, "project")).toMatchObject({
    status: "conflict",
  });
  expect(await readFile(join(current, "project.md"), "utf8")).toBe(
    "Independent change",
  );
  await rm(current, { recursive: true });

  await put(
    join(base, ".a2c-migration-interrupted", "data", "project.md"),
    "Partial staging",
  );
  const retry = await migrateContextDirectory(base, "project");
  await migrateContextDirectory(base, "project", retry.token);
  expect(await readFile(join(current, "project.md"), "utf8")).toBe("Second");
  expect(await exists(join(base, ".a2c-migration-interrupted"))).toBe(true);
}, 20_000);

it("rejects unsafe storage roots, active locks and legacy nested skills without a layout review", async () => {
  const legacy = join(base, ".contextant");
  const external = join(base, "external");
  await mkdir(external);
  await symlink(external, legacy, "junction");
  await expect(migrateContextDirectory(base, "project")).rejects.toThrow(
    "symbolic links",
  );
  await rm(legacy);
  await put(join(legacy, "skills", "local", "SKILL.md"), "Legacy skill");
  await expect(migrateContextDirectory(base, "project")).rejects.toThrow(
    "migrate --layout",
  );
  await put(join(legacy, "projects.yaml.lock"), "active");
  await expect(migrateContextDirectory(base, "global")).rejects.toThrow("busy");
  expect(await exists(join(base, ".a2c"))).toBe(false);
});
