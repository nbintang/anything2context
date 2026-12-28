import { Hono } from "hono";
import {
  inventoryConfiguredSkills,
  previewConfiguredSkill,
} from "@anything2context/storage";
import type { SkillInventory } from "@/services/skill-inventory";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";
export function registerProjectInventory(
  api: Hono,
  home: string,
  inventory: SkillInventory,
) {
  api.get("/project-inventory", async (c) => {
    const projectId = c.req.query("projectId");
    const { rows, unavailable, projectPackages } = projectId
      ? await inventory.projectInventory(projectId)
      : await inventory.allProjectsInventory();
    let configuredError: string | undefined;
    const configured = await inventoryConfiguredSkills(
      home,
      projectPackages,
    ).catch(() => {
      configuredError = "Could not read the configured global skills source.";
      return [];
    });
    const results = [...rows, ...configured];
    return c.json({
      rows:
        c.req.query("view") === "index" ? inventory.index(results) : results,
      unavailable,
      configuredError,
    });
  });
  api.get("/configured-preview", async (c) =>
    skillFileResponse(
      c,
      await previewConfiguredSkill(
        home,
        c.req.query("id") ?? "",
        skillFileRequest(c),
      ),
      true,
    ),
  );
}
