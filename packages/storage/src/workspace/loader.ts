import { readApplicationFile } from "@/filesystem/application-file";
import { readBoundedFile } from "@/filesystem/file-operations";
import { ContextStoreError } from "@/filesystem/errors";
import { expandBlocks } from "@/context/blocks";
import {
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import { safePath } from "@/filesystem/paths";
import {
  globalSkillDirectory,
  globalSkillManifests,
} from "@/skills/configured-source";
import { projectSkills } from "@/skills/project/inventory";
import {
  projectContextHome,
  resolveContextHome,
} from "@/workspace/context-home";
import { discoverProject } from "@/workspace/discovery";
import {
  type ContextLayer,
  legacyPrivateMarkdown,
  object,
  parseConfiguration,
  parseProfile,
  parseSkill,
  parseConfigurationData,
  resolveContext,
  resolveSkills,
} from "@anything2context/core";
import { lstat, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export async function loadLayer(
  home: string,
  scope: ContextLayer["scope"],
  budget?: { bytes: number; entries: number; privateSources?: Set<string> },
): Promise<ContextLayer> {
  const file = await readApplicationFile(
    home,
    join(home, "config.toml"),
    budget && 512 * 1024,
  );
  const config = parseConfiguration(file.source, file.format);
  const entries: ContextLayer["entries"] = [];
  const { canonical, legacy } = await projectContextSources(
    home,
    true,
    budget?.entries,
  );
  const slots = new Map<string, Buffer>();
  for (const source of [...canonical, ...legacy]) {
    const name = relative(home, source).split(sep).join("/");

    await safePath(home, source);
    const info = await lstat(source);
    if (budget && (!info.isFile() || info.nlink !== 1))
      throw new ContextStoreError(412, "Context inventory changed.");
    const bytes = budget
      ? await readBoundedFile(source, Math.min(512 * 1024, budget.bytes), {
          tooLarge: "Existing context exceeds conversion limits.",
          changed: "Context inventory changed.",
        })
      : await readFile(source);
    if (budget) budget.bytes -= bytes.length;
    if (
      name.startsWith("context/") &&
      slots.get(name.slice("context/".length))?.equals(bytes)
    )
      continue;
    const parsed = readProjectContextSource(bytes, name, info.mtime, scope);
    if (budget?.privateSources) {
      try {
        if (legacyPrivateMarkdown(parsed.source))
          budget.privateSources.add(source);
      } catch {
        budget.privateSources.add(source);
      }
    }
    entries.push({ source, scope, document: parsed.document });
    slots.set(name, bytes);
  }
  return { scope, config, entries };
}

async function loadWorkspaceSkills(
  home: string,
  project: string | undefined,
  activation: ContextLayer["config"]["skills"],
) {
  const skillSources = project ? await projectSkills(project) : [];
  if (!project) {
    const folder = await globalSkillDirectory(home);
    for (const path of folder ? await globalSkillManifests(folder) : [])
      skillSources.push(
        parseSkill(
          await readFile(await safePath(folder!, path), "utf8"),
          path,
          "global",
        ),
      );
  }
  return resolveSkills(
    skillSources,
    Object.fromEntries(
      Object.entries(activation).filter(([name]) =>
        skillSources.some((skill) => skill.name === name),
      ),
    ),
  );
}

export async function loadWorkspaceSummary(home: string, project?: string) {
  const scope = project ? "project" : "global";
  const layer = await loadLayer(
    project ? projectContextHome(project) : home,
    scope,
  );
  const skills = await loadWorkspaceSkills(home, project, layer.config.skills);
  return {
    documents: layer.entries.length,
    skills: skills
      .filter((skill) => skill.scope === scope)
      .map((skill) => skill.name),
  };
}

export async function loadWorkspace(
  options: {
    home?: string;
    dir?: string;
    global?: boolean;
    projectOnly?: boolean;
    profile?: string;
  } = {},
) {
  const home = resolveContextHome(options.home);
  const project = options.global
    ? undefined
    : await discoverProject(options.dir, home);
  if (options.projectOnly && !project)
    throw new Error("No initialized project found");
  const local = project
    ? await loadLayer(projectContextHome(project), "project")
    : undefined;
  const inherit =
    !options.projectOnly && local?.config.inherit_global !== false;
  const global = inherit
    ? await loadLayer(home, "global")
    : { scope: "global" as const, config: parseConfiguration(), entries: [] };
  const layers = [
    ...(!options.projectOnly && local?.config.inherit_global !== false
      ? [global]
      : []),
    ...(local ? [local] : []),
  ];
  const saved =
    project && options.profile === undefined
      ? await readApplicationFile(
          project,
          join(projectContextHome(project), "profile.local.toml"),
        )
      : undefined;
  const state =
    saved?.source === undefined
      ? undefined
      : object(parseConfigurationData(saved.source, saved.format));
  if (state && state.schema_version !== 1)
    throw new Error("Unsupported profile schema_version");
  const profile = parseProfile(
    options.profile ?? state?.profile ?? "development",
  );
  const blocks = await expandBlocks(home, layers, profile);
  const resolution = resolveContext(layers, profile);
  const skills = await loadWorkspaceSkills(
    home,
    project,
    (project ? local : global)?.config.skills ?? {},
  );
  return {
    home,
    project,
    layers,
    resolution,
    blocks,
    profile,
    skills,
  };
}
