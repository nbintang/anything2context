import { object, parseYaml, type Configuration } from "./config.js";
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
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(
    source,
  );
  if (!match) throw new Error(`Invalid SKILL.md: ${path}`);
  const metadata = object(parseYaml(match[1]!));
  if (
    typeof metadata.name !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.name) ||
    typeof metadata.description !== "string" ||
    !metadata.description.trim()
  )
    throw new Error(`Invalid skill metadata: ${path}`);
  return {
    name: metadata.name,
    description: metadata.description,
    metadata,
    body: match[2]!,
    source: path,
    scope,
  };
}
export function resolveSkills(
  skills: Skill[],
  activation: Configuration["skills"],
) {
  const byName = new Map<string, Skill>();
  for (const scope of ["global", "project"] as const)
    for (const skill of skills
      .filter((s) => s.scope === scope)
      .sort((a, b) => a.source.localeCompare(b.source))) {
      if (byName.get(skill.name)?.scope === scope)
        throw new Error(`Duplicate skill: ${skill.name}`);
      byName.set(skill.name, skill);
    }
  for (const [name, rule] of Object.entries(activation))
    if (rule.enabled && !byName.has(name))
      throw new Error(`Missing activated skill: ${name}`);
  return [...byName.values()].map((skill) => {
    const rule = activation[skill.name];
    if (
      rule?.enabled &&
      rule.version &&
      skill.metadata.version !== rule.version
    )
      throw new Error(`Skill version mismatch: ${skill.name}`);
    return { ...skill, active: rule?.enabled === true };
  });
}
