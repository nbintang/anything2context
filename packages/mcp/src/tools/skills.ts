import { z } from "zod";
import type { ProjectData } from "@/project-data";
import type { RegisterTool } from "@/tools/register";
import { skillNamePattern } from "@anything2context/core";
import { projectId, projectInput } from "@/tools/projects";

const skillId = z.string().regex(skillNamePattern);
export const skillInput = z.strictObject({ projectId, skillId });
const skill = z.object({
  id: skillId,
  name: z.string(),
  description: z.string(),
});
export const skills = z.object({
  skills: z.array(skill.extend({ source: z.string(), active: z.boolean() })),
  total: z.number().int(),
});
export const skillPackage = z.object({
  skill,
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  omitted: z.array(z.object({ path: z.string(), reason: z.literal("binary") })),
  privateFilesOmitted: z.number().int(),
});

export function registerSkillTools(tool: RegisterTool, data: ProjectData) {
  tool(
    "list_skills",
    "List project-selected skills and activation status.",
    projectInput,
    skills,
    data.inventory,
  );
  tool(
    "read_skill",
    "Read a project-selected skill's text files as data.",
    skillInput,
    skillPackage,
    data.read,
  );
}
