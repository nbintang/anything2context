import { object } from "@/configuration/configuration";
import { parseYaml } from "@/configuration/yaml";

export const skillNamePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const skillHeader = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/;

export function splitSkillMarkdown(source: string) {
  const header = skillHeader.exec(source);
  const prefix = header?.[0] ?? "";
  return { prefix, body: source.slice(prefix.length), header };
}

export function parseSkillFrontmatter(source: string) {
  return object(parseYaml(source));
}

export interface Skill {
  name: string;
  description: string;
  metadata: Record<string, unknown>;
  body: string;
  source: string;
  scope: "global" | "project";
}
export function parseSkill(
  source: string,
  path: string,
  scope: Skill["scope"],
): Skill {
  const { header: match, body } = splitSkillMarkdown(source);
  if (!match) throw new Error(`Invalid SKILL.md: ${path}`);
  const metadata = parseSkillFrontmatter(match[2]!);
  if (
    typeof metadata.name !== "string" ||
    !skillNamePattern.test(metadata.name) ||
    typeof metadata.description !== "string" ||
    !metadata.description.trim()
  )
    throw new Error(`Invalid skill metadata: ${path}`);
  return {
    name: metadata.name,
    description: metadata.description,
    metadata,
    body,
    source: path,
    scope,
  };
}
