import {
  contextDirectory,
  legacyContextDirectory,
  projectContextHome,
} from "./context-home.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  maxArchiveDownloadBytes,
  maxArchiveFileBytes,
  readSkillZip,
  ZipError,
} from "@anything2context/core/skill-zip";
import {
  isPrivateMarkdown,
  parseSkill,
  type SkillImportResolution,
} from "@anything2context/core";
import { ContextStoreError } from "./context-store.js";
import { projectContextSources } from "./project-context-source.js";
import {
  builtinSkillSources,
  canonicalSkillSource,
  legacySkillSources,
  installSkillArchivePackages,
  skillResourceHasSecret,
} from "./project-skills.js";
import type { ResourceMode } from "./project-archive.js";
import { parseConfiguration } from "@anything2context/core";
import { decodeMarkdown, rememberArchivePath } from "./files.js";
import {
  addProject,
  importedProjectsPath,
  registeredProjects,
} from "./project-registry.js";
import { initialize, loadLayer, safePath } from "./workspace.js";
import { recordWorkspaceActivity } from "./workspace-activity.js";

export const maxProjectImportBytes = maxArchiveDownloadBytes;

export function importSkillArchive(
  project: string,
  archive: Uint8Array,
  review?: { resolution: SkillImportResolution; token: string },
) {
  if (archive.byteLength > maxProjectImportBytes)
    throw new ContextStoreError(413, "The ZIP exceeds 72 MiB.");
  return installSkillArchivePackages(
    project,
    () => readLegacyProjectArchive(archive, "skills"),
    review,
  );
}

export function readLegacyProjectArchive(
  archive: Uint8Array,
  mode: ResourceMode | "managed",
) {
  const contextConfig = (name: string) =>
    [contextDirectory, legacyContextDirectory].some(
      (folder) => name === folder + "/config.yaml",
    );
  const skillFolders = [...builtinSkillSources, ...legacySkillSources];
  function skillPrefix(path: string) {
    return skillFolders.find((source) =>
      path.toLowerCase().startsWith(source + "/"),
    );
  }
  const modes = new Map<string, number>();
  try {
    const { files, directories, contents } = readSkillZip(archive, {
      skipExcluded: mode === "managed",
      maxFileBytes: mode === "managed" ? maxArchiveFileBytes : undefined,
      select(name, directory) {
        const skill = skillPrefix(name);
        if (skill ? mode === "context" : mode === "skills") return false;
        if (directory)
          return mode === "managed" || (!!skill && name.split("/").length > 3);
        if (
          mode !== "managed" &&
          !skill &&
          !contextConfig(name) &&
          !/\.(?:md|markdown)$/i.test(name)
        )
          throw new ZipError(
            422,
            "Context ZIP entries must be Markdown or .a2c/config.yaml.",
          );
        return true;
      },
    });
    if (!files.size)
      throw new ContextStoreError(
        422,
        "The ZIP does not contain the selected resources.",
      );
    for (const [name, bytes] of contents) {
      const modeBits = files.get(name)!.mode;
      const skill = skillPrefix(name);
      if (mode === "managed") modes.set(name, modeBits);
      else if (skill)
        modes.set(canonicalSkillSource + name.slice(skill.length), modeBits);
      if (mode === "managed") continue;
      if (skillResourceHasSecret(bytes))
        throw new ContextStoreError(422, `Possible secret in archive: ${name}`);
      if (!skillPrefix(name)) {
        try {
          const source = decodeMarkdown(bytes);
          if (contextConfig(name)) parseConfiguration(source);
          else isPrivateMarkdown(source);
        } catch {
          throw new ContextStoreError(
            422,
            `Check the context encoding or metadata: ${name}`,
          );
        }
      }
    }
    if (mode === "managed")
      return { files: contents, directories, modes };
    const output = new Map<string, Uint8Array>();
    const skillPackages = new Set<string>();
    const skillNames = new Set<string>();
    const destinationPaths = new Map<string, string>();
    for (const name of directories) {
      const prefix = skillPrefix(name)!;
      const path = canonicalSkillSource + name.slice(prefix.length);
      const parts = path.slice(0, -1).split("/");
      if (parts.length < 3) continue;
      rememberArchivePath(destinationPaths, parts, true);
    }
    for (const [name, bytes] of contents) {
      const prefix = skillPrefix(name);
      const path = prefix
        ? canonicalSkillSource + name.slice(prefix.length)
        : name.startsWith(legacyContextDirectory + "/")
          ? contextDirectory + name.slice(legacyContextDirectory.length)
          : name;
      rememberArchivePath(destinationPaths, path.split("/"));
      if (prefix) {
        const parts = path.split("/");
        if (parts.length < 4)
          throw new ContextStoreError(
            422,
            `Skill package directory required: ${name}`,
          );
        const folder = parts.slice(0, 3).join("/");
        skillPackages.add(folder);
        if (parts.length === 4 && parts[3] === "SKILL.md") {
          const skill = parseSkill(decodeMarkdown(bytes), name, "project");
          if (skillNames.has(skill.name))
            throw new ContextStoreError(
              422,
              `Duplicate skill identity in ZIP: ${skill.name}`,
            );
          skillNames.add(skill.name);
        }
      }
      output.set(path, bytes);
    }
    for (const folder of skillPackages)
      if (!output.has(folder + "/SKILL.md"))
        throw new ContextStoreError(422, `Missing SKILL.md: ${folder}`);
    return {
      files: output,
      modes,
      skillNames: [...skillNames],
      directories: [...destinationPaths.values()].filter((path) =>
        path.endsWith("/"),
      ),
    };
  } catch (error) {
    if (error instanceof ContextStoreError) throw error;
    if (error instanceof ZipError)
      throw new ContextStoreError(error.status, error.message);
    throw new ContextStoreError(422, "Could not read the ZIP archive.");
  }
}

export async function importProjectArchive(
  home: string,
  name: string,
  archive: Uint8Array,
  mode: ResourceMode = "context",
) {
  if (archive.byteLength > maxProjectImportBytes)
    throw new ContextStoreError(413, "The ZIP exceeds 72 MiB.");
  const projectName = name.trim();
  if (
    !projectName ||
    projectName.length > 120 ||
    Array.from(projectName).some((character) => character.charCodeAt(0) < 32)
  )
    throw new ContextStoreError(
      400,
      "Enter a project name between 1 and 120 characters.",
    );

  const { files, directories, modes, skillNames } = readLegacyProjectArchive(
    archive,
    mode,
  );
  const parent = await safePath(home, importedProjectsPath(home));
  await mkdir(parent, { recursive: true });
  const slug = projectName
    .replace(/[^a-z0-9_-]+/gi, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  const project = await mkdtemp(join(parent, `${slug || "project"}-`));
  try {
    for (const name of directories)
      await mkdir(await safePath(project, join(project, name)), {
        recursive: true,
      });
    for (const [name, bytes] of files) {
      const path = await safePath(project, join(project, ...name.split("/")));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, {
        flag: "wx",
        mode: 0o600 | (modes.get(name) ?? 0),
      });
    }
    const contextRoot = projectContextHome(project);
    const { canonical, legacy } = await projectContextSources(contextRoot);
    await initialize(contextRoot, "project", {
      inheritGlobal: false,
      defaultContext: mode !== "skills" && !canonical.length && !legacy.length,
    });
    try {
      await loadLayer(contextRoot, "project");
    } catch {
      throw new ContextStoreError(
        422,
        "Review the imported context and skill frontmatter before importing again.",
      );
    }
    const record = await addProject(home, { path: project, name: projectName });
    await recordWorkspaceActivity(home, "project-initialized", record);
    await recordWorkspaceActivity(home, "skill-imported", record, skillNames ?? []);
    return record;
  } catch (error) {
    const registered = await registeredProjects(home).catch(() => undefined);
    if (registered && !registered.includes(project))
      await rm(await safePath(parent, project), {
        recursive: true,
        force: true,
      });
    throw error;
  }
}
