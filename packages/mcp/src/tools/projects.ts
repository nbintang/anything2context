import { z } from "zod";
import type { ProjectData } from "@/project-data";
import type { RegisterTool } from "@/tools/register";

export const projectId = z.string().regex(/^[\w-]+$/);
export const projectInput = z.strictObject({ projectId });
export const project = z.object({ id: projectId, name: z.string() });
const projects = z.object({
  projects: z.array(project.extend({ available: z.boolean() })),
  total: z.number().int(),
});
export const overview = project.extend({
  contextAvailable: z.boolean(),
  skillsAvailable: z.boolean(),
});

export function registerProjectTools(tool: RegisterTool, data: ProjectData) {
  tool(
    "list_projects",
    "List registered Anything2Context projects.",
    z.strictObject({}),
    projects,
    data.list,
  );
  tool(
    "get_project",
    "Read metadata and availability for a registered project.",
    projectInput,
    overview,
    data.overview,
  );
}
