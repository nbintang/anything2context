import { Hono } from "hono";
import {
  createMySkill,
  editMySkill,
  inventoryManagedSkills,
  organizeMySkill,
  readMySkill,
  previewMySkillFile,
  type ManagedOrganization,
} from "@anything2context/storage";
import { bad, jsonLimit } from "@/routes/managed-skills/validation";
import type { SkillInventory } from "@/services/skill-inventory";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";
export function registerLibrary(
  api: Hono,
  home: string,
  inventory: SkillInventory,
) {
  function organization(value: unknown): ManagedOrganization {
    if (value === undefined) return {};
    if (!value || typeof value !== "object") bad();
    const { category, tags } = value as Record<string, unknown>;
    if (
      (category !== undefined &&
        (typeof category !== "string" || category.length > 80)) ||
      (tags !== undefined &&
        (!Array.isArray(tags) ||
          tags.length > 30 ||
          tags.some((tag) => typeof tag !== "string" || tag.length > 80)))
    )
      bad("Invalid category or tags.");
    return {
      ...(typeof category === "string" && { category: category.trim() }),
      ...(Array.isArray(tags) && {
        tags: [
          ...new Set(tags.map((tag: string) => tag.trim()).filter(Boolean)),
        ],
      }),
    };
  }
  api.post("/inventory-page", jsonLimit, async (c) => {
    const input: unknown = await c.req.json().catch(() => null);
    if (!Array.isArray(input) || input.length === 0 || input.length > 24)
      bad("Choose up to 24 skill entries.");
    return c.json(inventory.page(input));
  });

  api.get("/", async (c) => {
    const rows = await inventoryManagedSkills(home);
    return c.json(
      c.req.query("view") === "index" ? inventory.index(rows) : rows,
    );
  });
  api.get("/package", async (c) =>
    c.json(
      await readMySkill(home, c.req.query("name") ?? "", c.req.query("file")),
    ),
  );
  api.get("/package/resource", async (c) =>
    skillFileResponse(
      c,
      await previewMySkillFile(
        home,
        c.req.query("name") ?? "",
        skillFileRequest(c),
      ),
    ),
  );
  api.post("/", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      typeof input?.name !== "string" ||
      typeof input.description !== "string"
    )
      bad();
    return c.json(
      await createMySkill(
        home,
        input.name,
        input.description,
        organization(input.organization),
      ),
      201,
    );
  });
  api.put("/organization", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (typeof input?.name !== "string") bad();
    return c.json(
      await organizeMySkill(home, input.name, organization(input.organization)),
    );
  });
  for (const method of ["post", "put"] as const) {
    api[method]("/package", jsonLimit, async (c) => {
      const input = await c.req.json().catch(() => null);
      if (
        typeof input?.text !== "string" ||
        (method === "put" && !input.approval) ||
        (method === "put" && typeof input.approval !== "string")
      )
        bad();
      return c.json(
        await editMySkill(
          home,
          c.req.query("name") ?? "",
          c.req.query("file") ?? "SKILL.md",
          input.text,
          c.req.header("If-Match"),
          method === "put" ? input.approval : undefined,
        ),
      );
    });
  }
}
