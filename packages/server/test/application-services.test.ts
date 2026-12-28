import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  agentSourceLibrary,
  discoverRegistry,
  registryPackagePreview,
} from "@anything2context/storage";
import {
  createSkillImportService,
  createSkillInventory,
  type ImportSource,
} from "@anything2context/server/services";
import { expect, it } from "vitest";
import { createApp } from "../src/index.js";

it("lists every registered project's skills and deduplicates configured packages", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "anything2context-skills-inventory-"),
  );
  const home = join(root, "home");
  const app = createApp(home, root);
  const base = "http://127.0.0.1:3210";
  const inventory = (query = "") =>
    app.request(base + "/api/managed-skills/project-inventory" + query);
  try {
    const projects = [];
    for (const name of ["Alpha", "Beta", "Offline"]) {
      const path = join(root, name);
      const skillName = name.toLowerCase() + "-review";
      const source = join(path, ".agents", "skills");
      const skill = join(source, skillName);
      await mkdir(skill, { recursive: true });
      await writeFile(
        join(skill, "SKILL.md"),
        "---\nname: " + skillName + "\ndescription: Review fixture\n---\n",
      );
      const response = await app.request(base + "/api/project-records", {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: JSON.stringify({ name, path, initialize: true }),
      });
      expect(response.status).toBe(201);
      const { id } = await response.json();
      projects.push({ id, path, source, skillName });
    }
    const [alpha, beta, offline] = projects;
    await rm(offline.path, { recursive: true });
    await writeFile(
      join(home, "config.toml"),
      "schema_version = 1\n[settings]\nskill_source = " +
        JSON.stringify(beta.source) +
        "\n",
    );
    const response = await inventory("?view=index");
    expect(response.status).toBe(200);
    const { rows, unavailable } = await response.json();
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining(
        [alpha, beta].map(({ id, skillName }) =>
          expect.objectContaining({ projectId: id, name: skillName }),
        ),
      ),
    );
    expect(unavailable).toEqual(["Offline"]);
    const scoped = await inventory("?projectId=" + alpha.id);
    expect(scoped.status).toBe(200);
    expect(
      (await scoped.json()).rows.filter((row: { projectId?: string }) => row.projectId),
    ).toEqual([
      expect.objectContaining({ projectId: alpha.id, name: alpha.skillName }),
    ]);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it("reads legacy managed metadata and only organizes categories and tags", async () => {
  const root = await mkdtemp(join(tmpdir(), "anything2context-skill-metadata-"));
  const app = createApp(join(root, "home"), root);
  const origin = "http://127.0.0.1:3210";
  const base = origin + "/api/managed-skills";
  const write = (path: string, method: string, data: unknown) =>
    app.request(base + path, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  try {
    const name = "legacy-review";
    expect(
      (await write("", "POST", { name, description: "Review fixture" })).status,
    ).toBe(201);
    const path = join(root, "home", "managed-skill-metadata", name + ".toml");
    const original = await readFile(path, "utf8");
    await writeFile(path, 'favorite = true\ncategory = "Legacy"\n' + original);
    const rows = async () => (await app.request(base + "?view=index")).json();
    const [row] = await rows();
    expect(row).toMatchObject({ name, category: "Legacy" });
    expect(row).not.toHaveProperty("favorite");
    expect(await readFile(path, "utf8")).toContain("favorite = true");
    expect(
      (
        await write("/organization", "PUT", {
          name,
          organization: { category: "Review", tags: ["fixture"], favorite: true },
        })
      ).status,
    ).toBe(200);
    expect((await rows())[0]).toMatchObject({
      id: row.id,
      name,
      category: "Review",
      tags: ["fixture"],
    });
    expect(await readFile(path, "utf8")).not.toContain("favorite");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

it("serializes import previews per service and rejects another instance's review", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "anything2context-import-service-"),
  );
  const home = join(root, "home");
  const skill = join(root, "fixture-review");
  const create = () =>
    createSkillImportService(
      home,
      agentSourceLibrary(home),
      registryPackagePreview(discoverRegistry(home)),
      createSkillInventory(home),
    );
  const imports = create();
  const pendingSource = Promise.withResolvers<ImportSource>();
  try {
    await mkdir(skill);
    await writeFile(
      join(skill, "SKILL.md"),
      "---\nname: fixture-review\ndescription: Review fixture\n---\n",
    );
    const previewing = imports.preview(() => pendingSource.promise);
    try {
      await expect(
        imports.preview(async () => ({ type: "folder", path: skill })),
      ).rejects.toMatchObject({ status: 412 });
    } finally {
      pendingSource.resolve({ type: "folder", path: skill });
    }
    const { id, token, rows } = await previewing;
    const decisions = [{ id: rows[0]!.id, action: "import" as const }];
    await expect(
      create().apply({ id, token, decisions }),
    ).rejects.toMatchObject({
      status: 412,
    });
    await expect(imports.apply({ id, token, decisions })).resolves.toEqual([
      { name: "fixture-review", status: "completed" },
    ]);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
