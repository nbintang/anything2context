import type { AgentSourceService } from "@/services/agent-sources";
import { Hono } from "hono";

import { bad, jsonLimit } from "@/routes/managed-skills/validation";
import type { SkillInventory } from "@/services/skill-inventory";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";
export function registerAgentSources(
  api: Hono,
  agentSources: AgentSourceService,
  inventory: SkillInventory,
) {
  api.post("/agent-sources/scan", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      (input.sourceId !== undefined && typeof input.sourceId !== "string")
    )
      bad();
    const data = await agentSources.scan(
      c.req.query("projectId"),
      input.sourceId,
    );
    return c.json(
      c.req.query("view") === "index"
        ? { ...data, packages: inventory.index(data.packages) }
        : data,
    );
  });
  api.post("/agent-sources/configuration", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      typeof input !== "object" ||
      (input.id !== undefined && typeof input.id !== "string") ||
      (input.remove !== undefined && typeof input.remove !== "boolean") ||
      (input.enabled !== undefined && typeof input.enabled !== "boolean")
    )
      bad();
    await agentSources.library.change(input);
    return c.json({ saved: true });
  });
  api.get("/agent-sources/package", async (c) =>
    skillFileResponse(
      c,
      await agentSources.library.resource(
        c.req.query("id") ?? "",
        skillFileRequest(c),
      ),
      true,
    ),
  );
}
