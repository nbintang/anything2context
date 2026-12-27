import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  invalid,
  maxSkillTextBytes,
  order,
  restrictedResource,
} from "@/skills/package-resources";
import {
  canonicalSkillSource,
  customPath,
  legacySkillSources,
  list,
  type Policy,
  settings,
  sourceRegistry,
  writableSource,
} from "@/skills/project/discovery";
import { configSource } from "@/skills/project/manager";
import {
  checkResources,
  type Package,
  readPackage,
  SkillManifestError,
} from "@/skills/project/package-files";
import { projectContextHome } from "@/workspace/context-home";
import {
  classifySkills,
  isPrivateMarkdown,
  parseConfiguration,
  selectSkillSources,
} from "@anything2context/core";
import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";

export async function inventory(
  project: string,
  custom: string[],
  includeLegacy = false,
  selectedSources?: readonly string[],
) {
  const sources = new Map(sourceRegistry);
  for (const path of custom)
    if (!sources.has(path)) sources.set(path, "Custom");
  if (includeLegacy)
    for (const path of legacySkillSources.filter((path) =>
      path.startsWith(basename(projectContextHome(project)) + "/"),
    ))
      sources.set(path, "Legacy Anything2Context");
  const packages: Package[] = [];
  const detected: { path: string; agent: string; error?: string }[] = [];
  const errors: {
    path: string;
    source: string;
    error: string;
    manifest: boolean;
  }[] = [];
  const destinationNames: string[] = [];
  const budget = { files: 0, bytes: 0 };
  for (const [source, agent] of sources) {
    if (selectedSources && !selectedSources.includes(source)) continue;
    try {
      const folder = await safePath(project, join(project, source));
      if (!(await exists(folder))) continue;
      const entries = await readdir(folder, { withFileTypes: true });
      detected.push({ path: source, agent });
      if (source === canonicalSkillSource)
        destinationNames.push(
          ...entries.map((entry) => entry.name).sort(order),
        );
      for (const entry of entries.sort((a, b) => order(a.name, b.name))) {
        const path = source + "/" + entry.name;
        try {
          if (entry.isSymbolicLink())
            throw invalid(`Linked skill package: ${path}`);
          if (!entry.isDirectory() || isExcludedArchiveSegment(entry.name))
            continue;
          if (isUnsafeArchiveSegment(entry.name))
            throw invalid(`Unsafe package name: ${path}`);
          const folder = await safePath(project, join(project, path));
          if (!(await exists(join(folder, "SKILL.md")))) continue;
          packages.push(await readPackage(project, source, path, budget));
        } catch (error) {
          errors.push({
            path,
            source,
            manifest: error instanceof SkillManifestError,
            error:
              error instanceof ContextStoreError
                ? error.message
                : "Could not read or validate SKILL.md and its resources.",
          });
        }
      }
    } catch {
      detected.push({
        path: source,
        agent,
        error: "Source is inaccessible or is a symbolic link.",
      });
    }
  }
  return { packages, detected, errors, destinationNames };
}

export function describe(packages: Package[]) {
  const states = classifySkills(
    packages.map((item) => ({
      name: item.skill.name,
      hash: item.hash,
      present: item.source === canonicalSkillSource,
    })),
  );
  return packages.map((item, index) => ({
    path: item.path,
    source: item.source,
    name: item.skill.name,
    description: item.skill.description,
    tags: Array.isArray(item.skill.metadata.tags)
      ? item.skill.metadata.tags.filter(
          (tag): tag is string => typeof tag === "string",
        )
      : [],
    modified: item.files.find((file) => file.path === "SKILL.md")?.modified,
    version: item.skill.metadata.version,
    status: states[index]!,
    files: item.files.map((file) => file.path),
    destination: canonicalSkillSource + "/" + item.skill.name,
  }));
}

export async function scanProjectSkills(project: string, additional?: unknown) {
  const state = await settings(project);
  const custom = [
    ...new Set([
      ...(state.policy?.custom ?? []),
      ...(list(additional) ?? []).map(customPath),
    ]),
  ];
  const result = await inventory(project, custom);
  return {
    policy: state.policy,
    sources: result.detected,
    skills: describe(result.packages),
    invalid: result.errors.map(({ path, source, error }) => ({
      path,
      source,
      error,
    })),
  };
}

export function identicalGroups(packages: Package[]) {
  const groups = new Map<string, Package[]>();
  for (const item of packages) {
    const name = item.skill.name;
    const group = groups.get(name) ?? [];
    group.push(item);
    groups.set(name, group);
  }
  return groups;
}

export async function selectedPackages(project: string) {
  const { policy } = await settings(project);
  if (policy?.mode === "skip") return [];
  const result = await inventory(
    project,
    policy?.custom ?? [],
    !policy,
    policy ? policy.sources : [canonicalSkillSource, ...legacySkillSources],
  );
  return selectInventoryPackages(result, policy);
}

export function selectInventoryPackages(
  result: Awaited<ReturnType<typeof inventory>>,
  policy?: Policy,
) {
  const packages = policy
    ? selectSkillSources(result.packages, policy)
    : result.packages.filter(
        (item) =>
          item.source === canonicalSkillSource ||
          (!result.detected.some(
            (source) => source.path === canonicalSkillSource,
          ) &&
            legacySkillSources.includes(item.source)),
      );
  return [...identicalGroups(packages).values()].flatMap((group) =>
    group.every((item) => item.hash === group[0]!.hash) ? [group[0]!] : [],
  );
}

export async function projectSkills(project: string) {
  return (await selectedPackages(project)).map((item) => item.skill);
}

/** Read the same package selected by the project resolver, by manifest name. */
export async function readSelectedProjectSkill(project: string, name: string) {
  const item = (await selectedPackages(project)).find(
    (candidate) => candidate.skill.name === name,
  );
  if (!item) throw new ContextStoreError(404, "Selected skill is unavailable.");
  checkResources(item);
  const files: { path: string; content: string }[] = [];
  const omitted: { path: string; reason: "binary" | "private" }[] = [];
  for (const file of item.files) {
    let content: string;
    try {
      content = decodeMarkdown(file.bytes);
    } catch {
      omitted.push({ path: file.path, reason: "binary" });
      continue;
    }
    if (file.bytes.length > maxSkillTextBytes)
      throw new ContextStoreError(413, "Skill file exceeds 512 KiB.");
    if (isPrivateMarkdown(content)) {
      if (file.path === "SKILL.md") throw invalid("Skill is private.");
      omitted.push({ path: file.path, reason: "private" });
    } else files.push({ path: file.path, content });
  }
  return { path: item.path, skill: item.skill, files, omitted };
}

export function knownOrigins(value: unknown): { source: string }[] {
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        typeof entry?.source === "string" ? [{ source: entry.source }] : [],
      )
    : [];
}

export async function manageProjectSkills(project: string) {
  const state = await settings(project);
  const result = await inventory(
    project,
    state.policy?.custom ?? [],
    !state.policy,
  );
  const { packages, detected, errors } = result;
  const selected = new Set(
    selectInventoryPackages(result, state.policy).map((item) => item.path),
  );
  const activation = parseConfiguration(await configSource(project)).skills;
  return {
    policy: state.policy,
    sources: [
      ...detected,
      ...(state.policy?.sources ?? [])
        .filter((path) => !detected.some((source) => source.path === path))
        .map((path) => ({
          path,
          agent: "Configured",
          error: "Selected source is missing.",
        })),
    ],
    consolidatedSources: [
      ...new Set(
        packages
          .filter((item) => item.source === canonicalSkillSource)
          .flatMap((item) =>
            knownOrigins(state.provenance?.[item.path]).map(({ source }) =>
              source.slice(0, source.lastIndexOf("/")),
            ),
          )
          .filter((source) => source && source !== canonicalSkillSource),
      ),
    ].sort(order),
    destinations: [
      canonicalSkillSource,
      ...detected
        .filter(
          (item) =>
            !item.error &&
            item.path !== canonicalSkillSource &&
            writableSource(item.path, state),
        )
        .map((item) => item.path),
    ],
    skills: describe(packages).map((item, index) => {
      const pkg = packages[index]!;
      const rule = activation[item.name];
      const issues: string[] = [];
      const diagnostics: string[] = [];
      if (item.name !== basename(item.path))
        issues.unshift("SKILL.md name must match its directory.");
      if (item.status === "conflicting")
        diagnostics.push("Different packages use this skill identity.");
      if (rule?.enabled && rule.version && rule.version !== item.version)
        diagnostics.push(
          "The package does not match the activated version pin.",
        );
      return {
        ...item,
        issues,
        diagnostics,
        active:
          selected.has(item.path) &&
          rule?.enabled === true &&
          (!rule.version || rule.version === item.version),
        canActivate:
          selected.has(item.path) &&
          !issues.length &&
          !diagnostics.length &&
          !pkg.files.some(restrictedResource),
      };
    }),
    invalid: errors.filter(({ manifest }) => manifest),
    unavailable: errors.filter(({ manifest }) => !manifest),
  };
}
