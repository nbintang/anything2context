import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
