import { Hono } from "hono";
import {
  discoverRegistry,
  inventoryManagedSkills,
  registryPackagePreview,
} from "@anything2context/storage";
import { bad } from "@/routes/managed-skills/validation";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";
export function registerDiscover(
  api: Hono,
  home: string,
  registry: ReturnType<typeof discoverRegistry>,
  registryPackage: ReturnType<typeof registryPackagePreview>,
) {
  api.get("/discover", async (c) => {
    const { status, search } = await registry.open();
    const inventory = search
      ? await inventoryManagedSkills(home).catch(() => undefined)
      : undefined;
    return c.json({
      status,
      results: search?.browse(c.req.query(), inventory),
    });
  });
  api.get("/discover/status", async (c) =>
    c.json((await registry.open()).status),
  );
  api.post("/discover/sync", async (c) => {
    await registry.sync();
    return c.json(registry.status());
  });
  api.get("/discover/package", async (c) => {
    const { id, commit, file = "SKILL.md" } = c.req.query();
    if (!id || !commit || file.length > 512)
      bad("Invalid catalog package reference.");
    return skillFileResponse(
      c,
      await registryPackage.preview({ id, commit }, skillFileRequest(c)),
      true,
    );
  });
}
