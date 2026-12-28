import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parseConfiguration, parseToml } from "@anything2context/core";
import { createSettingsStore, initialize, migrateToml } from "../src/index.js";

let home: string;
const source =
  'schema_version: 1\nsettings:\n  custom: { "with.dot": [false, 2] }\n';

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "a2c-toml-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

it("parses TOML strings containing YAML-looking lines", () => {
  const source =
    'schema_version = 1\n[settings]\nnote = """first\nschema_version: 2\n"""\n';
  expect(parseConfiguration(source).settings.note).toBe(
    "first\nschema_version: 2\n",
  );
});

it("keeps legacy files readable until reviewed migration creates TOML", async () => {
  const old = join(home, "config.yaml");
  const canonical = join(home, "config.toml");
  await writeFile(old, source);
  await initialize(home, "global");
  await expect(readFile(canonical)).rejects.toMatchObject({ code: "ENOENT" });
  const store = createSettingsStore(home);
  const snapshot = await store.getRaw(undefined, false);
  expect(snapshot.source).toBe(source);
  expect(parseToml(snapshot.editableSource).settings).toEqual({
    custom: { "with.dot": [false, 2] },
  });
  const plan = await migrateToml(home, "global");
  expect(plan.changes).toEqual([
    {
      file: canonical,
      from: old,
      diff: expect.stringContaining("+schema_version = 1"),
    },
  ]);
  await expect(readFile(canonical)).rejects.toMatchObject({ code: "ENOENT" });
  await migrateToml(home, "global", plan.token);
  expect(await readFile(old, "utf8")).toBe(source);
  expect((await migrateToml(home, "global")).changes).toEqual([]);
  await writeFile(canonical, "schema_version: 1\n");
  await expect(store.getForm(undefined, "general")).rejects.toMatchObject({
    status: 422,
  });
});

it("rejects replaced destinations, stale previews and values that would be lost", async () => {
  const old = join(home, "config.yaml");
  const canonical = join(home, "config.toml");
  await writeFile(old, source);
  const plan = await migrateToml(home, "project");
  await writeFile(canonical, "schema_version = 1\n");
  await expect(migrateToml(home, "project", plan.token)).rejects.toMatchObject({
    status: 412,
  });
  expect(await readFile(canonical, "utf8")).toBe("schema_version = 1\n");
  await rm(canonical);
  await writeFile(old, source + "  nullable: null\n");
  const blocked = await migrateToml(home, "project");
  expect(blocked.conflicts).toEqual([
    { file: old, error: expect.stringContaining("settings.nullable") },
  ]);
  await expect(
    migrateToml(home, "project", blocked.token),
  ).rejects.toMatchObject({ status: 412 });
  await expect(readFile(canonical)).rejects.toMatchObject({ code: "ENOENT" });
});

it("migrates global registries, agent preferences and managed skill sidecars", async () => {
  await mkdir(join(home, "managed-skill-metadata"));
  await writeFile(
    join(home, "projects.yaml"),
    "schema_version: 2\nprojects: []\n",
  );
  await writeFile(
    join(home, "agent-sources.yaml"),
    "schema_version: 1\ncustom: []\ndisabled: []\n",
  );
  await writeFile(
    join(home, "managed-skill-metadata", "review.yaml"),
    "schema_version: 1\norigin: { type: github, packageLicense: null }\n",
  );
  const plan = await migrateToml(home, "global");
  expect(plan.conflicts).toEqual([]);
  expect(plan.changes).toHaveLength(3);
  await migrateToml(home, "global", plan.token);
  const metadata = await readFile(
    join(home, "managed-skill-metadata", "review.toml"),
    "utf8",
  );
  expect(parseToml(metadata).origin).toEqual({ type: "github" });
});
