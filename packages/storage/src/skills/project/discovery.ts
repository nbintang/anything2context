import { readApplicationFile } from "@/filesystem/application-file";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { invalid, key, order } from "@/skills/package-resources";
import {
  contextDirectory,
  legacyContextDirectory,
  projectContextHome,
} from "@/workspace/context-home";
import {
  type SkillSourceSelection,
  object,
  parseConfigurationData,
} from "@anything2context/core";
import { join } from "node:path";

export const canonicalSkillSource = ".agents/skills";
export const privateSkillRoot = ".agents/private";

export const sourceRegistry = new Map([
  [canonicalSkillSource, "Shared"],
  [".claude/skills", "Claude"],
  [".cursor/skills", "Cursor"],
  [".gemini/skills", "Gemini"],
  [".codex/skills", "Codex"],
  [".github/skills", "GitHub"],
  [".opencode/skills", "OpenCode"],
  [".windsurf/skills", "Windsurf"],
]);

export const builtinSkillSources = [...sourceRegistry.keys()];

export const nestedSkillPaths = ["skills", ".agents/skills", "context/skills"];

export const legacySkillSources = [
  contextDirectory,
  legacyContextDirectory,
].flatMap((folder) => nestedSkillPaths.map((path) => folder + "/" + path));

export const policyPath = (project: string) =>
  join(projectContextHome(project), "skill-sources.toml");

export interface Policy extends SkillSourceSelection {
  custom: string[];
}

export function list(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > 2000 ||
    value.some((item) => typeof item !== "string" || !item || item.length > 512)
  )
    throw invalid("Expected a list of relative paths.");
  return [...new Set<string>(value)].sort(order);
}

export function mapping(value: unknown) {
  const entries = Object.entries(object(value ?? {})).sort(([a], [b]) =>
    order(a, b),
  );
  if (
    entries.length > 2000 ||
    entries.some(([, entry]) => typeof entry !== "string" || entry.length > 512)
  )
    throw invalid("Invalid skill conflict choices.");
  return Object.fromEntries(entries) as Record<string, string>;
}

export function customPath(path: string) {
  if (
    path
      .split("/")
      .some(
        (segment) =>
          isUnsafeArchiveSegment(segment) ||
          isExcludedArchiveSegment(segment) ||
          [contextDirectory, legacyContextDirectory].includes(key(segment)) ||
          (key(segment) === ".agents" && path !== canonicalSkillSource),
      )
  )
    throw invalid(`Unsafe skill source: ${path}`);
  return path;
}

export function parsePolicy(input: Record<string, unknown>): Policy {
  const { mode } = input;
  if (mode !== "single" && mode !== "merge" && mode !== "skip")
    throw invalid("Choose a skill source mode.");
  const custom = (list(input.custom) ?? []).map(customPath);
  const sources = list(input.sources);
  const packages = list(input.packages);
  if (mode === "single" && sources?.length !== 1)
    throw invalid("Select exactly one source.");
  return { mode, custom, sources, packages };
}

export async function settings(project: string) {
  const file = await readApplicationFile(project, policyPath(project));
  const { path } = file;
  const source = file.source ?? "";
  if (!source) return { path, source, policy: undefined };
  const parsed = object(parseConfigurationData(source, file.format));
  if (parsed.schema_version !== 1)
    throw invalid("Unsupported skill source schema_version.");
  return {
    path,
    source,
    policy: parsePolicy(parsed),
    provenance: object(parsed.provenance ?? {}),
  };
}

type SourceSettings = Awaited<ReturnType<typeof settings>>;

export function writableSource(source: string, state: SourceSettings) {
  return (
    source === canonicalSkillSource ||
    state.policy?.sources?.includes(source) === true
  );
}

export function skillLocation(path: string, state: SourceSettings) {
  const source = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(source.length + 1);
  if (
    ![
      ...builtinSkillSources,
      ...legacySkillSources,
      ...(state.policy?.custom ?? []),
    ].includes(source) ||
    isUnsafeArchiveSegment(name) ||
    isExcludedArchiveSegment(name)
  )
    throw new ContextStoreError(
      404,
      "Skill package not found in this project.",
    );
  return { source, name };
}

export async function skillSourcePaths(project: string) {
  const custom = (await settings(project)).policy?.custom ?? [];
  return new Set(
    [...builtinSkillSources, ...legacySkillSources, ...custom].map(key),
  );
}
