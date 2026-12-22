import { object, parseYaml, type Configuration } from "./config.js";
import { parseDocument } from "yaml";

export type SkillImportResolution = "overwrite" | "duplicate";

export interface SkillImportConflict {
  name: string;
  existingPaths: string[];
  duplicatePath: string;
  replacement?: {
    path: string;
    manifestDiff: string;
    files: { path: string; status: "added" | "changed" | "removed" }[];
  };
  overwriteBlocked?: string;
}

export type SkillImportResult =
  { imported: string[] } | { conflicts: SkillImportConflict[]; token: string };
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

export function setSkillProperty(
  source: string,
  property: "description" | "name" | "version" | "license",
  value: string,
) {
  const { header, body } = splitSkillMarkdown(source);
  if (!header)
    throw new Error("Add YAML frontmatter before editing properties.");
  const document = parseDocument(header[2]!);
  if (document.errors.length)
    throw new Error("Fix the YAML frontmatter first.");
  object(document.toJS({ maxAliasCount: 0 }));
  document.set(property, value);
  const yaml = document.toString().trimEnd();
  return (
    header[1] +
    (header[1]!.endsWith("\r\n") ? yaml.replaceAll("\n", "\r\n") : yaml) +
    header[3] +
    body
  );
}

export function setSkillActivation(
  source: string,
  name: string,
  enabled: boolean,
) {
  const document = parseDocument(source);
  if (document.errors.length) throw new Error("Invalid project configuration.");
  document.toJS({ maxAliasCount: 0 });
  document.setIn(["skills", name, "enabled"], enabled);
  return document.toString();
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
