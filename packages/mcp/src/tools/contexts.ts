import { z } from "zod";
import type { ProjectData } from "@/project-data";
import type { RegisterTool } from "@/tools/register";
import { project, projectInput } from "@/tools/projects";

export const context = z.object({
  project,
  profile: z.string(),
  context: z.array(
    z.object({ id: z.string(), title: z.string(), content: z.string() }),
  ),
  provenance: z.array(
    z.object({
      id: z.string(),
      sourceId: z.string(),
      source: z.string(),
      scope: z.enum(["global", "project"]),
      blocks: z.array(z.string()),
    }),
  ),
  diagnostics: z.array(
    z.object({
      kind: z.enum(["duplicate", "conflict"]),
      sources: z.array(z.string()),
      message: z.string(),
    }),
  ),
  excluded: z.object({
    private: z.number().int(),
    restricted: z.number().int(),
  }),
});

export function registerContextTools(tool: RegisterTool, data: ProjectData) {
  tool(
    "get_project_context",
    "Read a project's resolved, shareable context.",
    projectInput,
    context,
    data.resolved,
  );
}
