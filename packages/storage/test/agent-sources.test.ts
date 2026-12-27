import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  agentSourceLibrary,
  applyManagedImport,
  inventoryManagedSkills,
  previewManagedImport,
} from "../src/index.js";
import { agentDefinitions } from "../src/skills/agent-sources/definitions.js";
import { detectAgents } from "../src/skills/agent-sources/detection.js";

let root: string;
let home: string;
let user: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "anything2context-agent-sources-"));
  home = join(root, "anything2context");
  user = join(root, "user");
  await mkdir(user);
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function skill(directory: string, name: string, description = "Example") {
  const target = join(directory, name);
  await mkdir(join(target, "references"), { recursive: true });
  await writeFile(join(target, "references", "notes.txt"), "Notes");
  await writeFile(
    join(target, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# Instructions\n`,
  );
  return target;
}

it("uses executable evidence and scans shared and compatibility roots independently", async () => {
  const codex = join(root, "codex-override");
  const shared = join(user, ".agents", "skills");
  await skill(join(shared, "group"), "research");
  await skill(join(codex, "skills"), "review");
  await mkdir(join(user, ".gemini", "skills"), { recursive: true });
  const local = join(user, ".local", "bin");
  await mkdir(local, { recursive: true });
  await writeFile(
    join(local, process.platform === "win32" ? "claude.exe" : "claude"),
    "",
    { mode: 0o755 },
  );
  const inventory = await agentSourceLibrary(home, user, {
    CODEX_HOME: codex,
  }).scan([]);
  expect(new Set(agentDefinitions.map(({ id }) => id)).size).toBe(
    agentDefinitions.length,
  );
  expect(inventory.agents).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "claude",
        status: "Installed",
        method: "Known installation location",
      }),
      expect.objectContaining({ id: "codex", status: "Not detected" }),
      expect.objectContaining({ id: "shared", status: "Not applicable" }),
    ]),
  );
  expect(
    (await detectAgents(user, { PATH: local })).find(
      (agent) => agent.id === "claude",
    )?.method,
  ).toBe("PATH");
  expect(
    inventory.sources.find((row) => row.name === "Gemini CLI skills"),
  ).toMatchObject({ count: 0, status: "Available" });
  expect(
    inventory.packages.find((row) => row.name === "research"),
  ).toMatchObject({
    fileCount: 2,
    importStatus: "Not imported",
    agentIds: expect.arrayContaining(["shared", "gemini", "codex"]),
  });
  expect(inventory.packages.find((row) => row.name === "review")?.path).toBe(
    await realpath(join(codex, "skills", "review")),
  );
});

it("persists custom configuration and rejects unsafe and overlapping roots", async () => {
  const directory = join(root, ".external");
  const target = await skill(directory, "review");
  const library = agentSourceLibrary(home, user, {});
  const fields = {
    name: "External",
    path: directory,
    enabled: true,
    agentIds: ["codex"],
  };
  await expect(
    library.change({ source: { ...fields, path: user } }),
  ).rejects.toThrow("dedicated");
  await expect(
    library.change({ source: { ...fields, path: home } }),
  ).rejects.toThrow("dedicated");
  const link = join(root, "shortcut");
  await symlink(directory, link, "junction");
  await expect(
    library.change({ source: { ...fields, path: link } }),
  ).rejects.toThrow("Symbolic links");
  await library.change({ source: fields });
  await expect(
    library.change({ source: { ...fields, path: target } }),
  ).rejects.toThrow("overlaps");
  const reloaded = agentSourceLibrary(home, user, {});
  const first = await reloaded.scan([]);
  const source = first.sources.find((row) => row.name === "External")!;
  const item = first.packages[0]!;
  await reloaded.change({ id: source.id, enabled: false });
  await expect(reloaded.preview(item.id, "SKILL.md")).rejects.toMatchObject({
    status: 412,
  });
  expect((await reloaded.scan([])).packages).toEqual([]);
  await reloaded.change({
    id: source.id,
    source: { ...fields, name: "Renamed" },
  });
  expect(
    (await reloaded.scan([], source.id)).sources.find(
      (row) => row.id === source.id,
    )?.name,
  ).toBe("Renamed");
  await reloaded.change({ id: source.id, remove: true });
  expect((await reloaded.scan([])).packages).toEqual([]);
  expect(await readFile(join(target, "references", "notes.txt"), "utf8")).toBe(
    "Notes",
  );
});

it("recognizes configured and active-project packages and preserves partial source results", async () => {
  const configured = join(user, ".claude", "skills");
  const project = join(root, "my-project", ".agents", "skills");
  const linked = join(user, ".copilot", "skills");
  await skill(configured, "configured");
  const projectPackage = await skill(project, "project");
  await mkdir(home);
  await writeFile(
    join(home, "config.yaml"),
    `schema_version: 1\nsettings:\n  skill_source: ${JSON.stringify(configured)}\n`,
  );
  await mkdir(join(user, ".copilot"));
  await symlink(project, linked, "junction");
  const invalid = await skill(configured, "invalid");
  await writeFile(join(invalid, "SKILL.md"), "Missing frontmatter");
  const oversized = await skill(configured, "oversized");
  await writeFile(join(oversized, "SKILL.md"), Buffer.alloc(512 * 1024 + 1));
  const library = agentSourceLibrary(home, user, {});
  await library.change({
    source: {
      name: "Project directory",
      path: project,
      enabled: true,
      agentIds: [],
    },
  });
  expect(await inventoryManagedSkills(home)).toEqual([]);
  const data = await library.scan([projectPackage]);
  expect(data.sources.find((row) => row.path === linked)).toMatchObject({
    status: "Unavailable",
  });
  expect(data.packages).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "configured",
        importStatus: "Already managed",
      }),
      expect.objectContaining({
        name: "project",
        importStatus: "Already managed",
      }),
      expect.objectContaining({ name: "invalid", validation: "invalid" }),
      expect.objectContaining({ name: "oversized", validation: "invalid" }),
    ]),
  );
  await expect(
    library.candidates(
      [data.packages.find((item) => item.name === "configured")!.id],
      [],
    ),
  ).rejects.toThrow("already belongs");
});

it("reviews bulk copies, compares duplicates, and rechecks revisions before writing", async () => {
  const codex = join(user, ".codex", "skills");
  const shared = join(user, ".agents", "skills");
  const gemini = join(user, ".gemini", "skills");
  const target = await skill(codex, "review");
  await skill(shared, "review");
  await skill(gemini, "review", "Different");
  await skill(codex, "research");
  const library = agentSourceLibrary(home, user, {});
  const scan = await library.scan([]);
  const chosen = scan.packages.filter(
    (item) => item.sourceName === "Codex CLI skills",
  );
  expect(
    chosen
      .find((item) => item.name === "review")
      ?.diagnostics.map((issue) => issue.message),
  ).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Identical"),
      expect.stringContaining("different content"),
    ]),
  );
  const ids = chosen.map((item) => item.id);
  const candidates = await library.candidates(ids, []);
  const preview = await previewManagedImport(home, candidates);
  const decisions = ids.map((id) => ({ id, action: "import" as const }));
  expect(
    await library.preview(
      chosen.find((item) => item.name === "review")!.id,
      "references/notes.txt",
    ),
  ).toMatchObject({ text: "Notes" });
  await expect(library.preview(ids[0]!, "../outside")).rejects.toThrow(
    "safe path",
  );
  await writeFile(
    join(target, "references", "notes.txt"),
    "Changed before confirmation",
  );
  await expect(
    applyManagedImport(
      home,
      await library.candidates(ids, []),
      decisions,
      preview.token,
    ),
  ).rejects.toMatchObject({ status: 412 });
  const fresh = await library.candidates(ids, []);
  const latest = await previewManagedImport(home, fresh);
  expect(
    await applyManagedImport(home, fresh, decisions, latest.token),
  ).toEqual(
    expect.arrayContaining([
      { name: "review", status: "completed" },
      { name: "research", status: "completed" },
    ]),
  );
  expect(await readFile(join(target, "references", "notes.txt"), "utf8")).toBe(
    "Changed before confirmation",
  );
  expect(
    (await inventoryManagedSkills(home)).find((item) => item.name === "review"),
  ).toMatchObject({
    origin: {
      type: "agent-source",
      source: await realpath(codex),
      path: "review",
      agentIds: ["codex"],
    },
  });
  const canonicalTarget = await realpath(target);
  const status = async () =>
    (await library.scan([])).packages.find((item) => item.path === canonicalTarget)
      ?.importStatus;
  expect(await status()).toBe("Imported");
  await writeFile(
    join(target, "references", "notes.txt"),
    "Changed after import",
  );
  expect(await status()).toBe("Source modified");
  expect(
    await readFile(
      join(home, "skills", "review", "references", "notes.txt"),
      "utf8",
    ),
  ).toBe("Changed before confirmation");
});

it("returns packages within scan limits when another package exceeds them", async () => {
  const shared = join(user, ".agents", "skills");
  const large = await skill(shared, "large");
  await truncate(join(large, "references", "notes.txt"), 64 * 1024 * 1024 + 1);
  await skill(join(shared, ...Array<string>(13).fill("group")), "too-deep");
  const healthy = await skill(shared, "healthy");
  const first = await skill(shared, "large-first");
  const second = await skill(shared, "large-second");
  for (const path of [first, second]) {
    await truncate(join(path, "references", "notes.txt"), 34 * 1024 * 1024);
  }
  await skill(healthy, "nested");
  const library = agentSourceLibrary(home, user, {});
  const data = await library.scan([]);
  expect(
    data.packages.map(({ name, validation }) => ({ name, validation })),
  ).toEqual(
    expect.arrayContaining([
      { name: "large", validation: "invalid" },
      { name: "healthy", validation: "not validated" },
      { name: "nested", validation: "not validated" },
      { name: "large-first", validation: "not validated" },
      { name: "large-second", validation: "not validated" },
    ]),
  );
  expect(data.packages.some((item) => item.name === "too-deep")).toBe(false);
  expect(data.sources.find((row) => row.path === shared)?.diagnostics).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "scan-incomplete" }),
    ]),
  );
  const item = data.packages.find((entry) => entry.name === "healthy")!;
  const [candidate] = await library.candidates([item.id], []);
  expect(candidate?.resources.files.map((file) => file.path)).toEqual([
    "SKILL.md",
    "references/notes.txt",
  ]);
});

it("rolls back a package when provenance cannot be written and completes the rest of the batch", async () => {
  const source = join(user, ".agents", "skills");
  await skill(source, "blocked");
  await skill(source, "healthy");
  await mkdir(join(home, "managed-skill-metadata", "blocked.yaml"), {
    recursive: true,
  });
  const library = agentSourceLibrary(home, user, {});
  const { packages } = await library.scan([]);
  const items = await library.candidates(
    packages.map(({ id }) => id),
    [],
  );
  const review = await previewManagedImport(home, items);
  const result = await applyManagedImport(
    home,
    items,
    items.map(({ id }) => ({ id, action: "import" })),
    review.token,
  );
  expect(result).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "blocked", status: "failed" }),
      expect.objectContaining({ name: "healthy", status: "completed" }),
    ]),
  );
  expect((await inventoryManagedSkills(home)).map((item) => item.name)).toEqual(
    ["healthy"],
  );
  expect(
    await readFile(join(source, "blocked", "references", "notes.txt"), "utf8"),
  ).toBe("Notes");
});
