import type { Configuration } from "@/configuration/configuration";
import type { Skill } from "@/skills/skill-document";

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

export function classifySkills(
  items: readonly { name: string; hash: string; present: boolean }[],
) {
  const hashes = new Map<string, Set<string>>();
  for (const { name, hash } of items) {
    const group = hashes.get(name) ?? new Set<string>();
    group.add(hash);
    hashes.set(name, group);
  }
  const seen = new Set(
    items
      .filter((item) => item.present)
      .map((item) => item.name + "/" + item.hash),
  );
  return items.map(({ name, hash, present }) => {
    if (hashes.get(name)!.size > 1) return "conflicting" as const;
    if (present) return "already present" as const;
    const identity = name + "/" + hash;
    if (seen.has(identity)) return "identical duplicate" as const;
    seen.add(identity);
    return "unique" as const;
  });
}

export interface SkillSourceSelection {
  mode: "single" | "merge" | "skip";
  sources?: string[];
  packages?: string[];
}

export function selectSkillSources<T extends { source: string; path: string }>(
  items: readonly T[],
  selection: SkillSourceSelection,
): T[] {
  if (selection.mode === "skip") return [];
  const sources = selection.sources && new Set(selection.sources);
  const packages = selection.packages && new Set(selection.packages);
  return items.filter(
    (item) =>
      (!sources || sources.has(item.source)) &&
      (!packages || packages.has(item.path)),
  );
}
