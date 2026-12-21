import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unzipSync } from "fflate";
import {
  isPrivateMarkdown,
  parseSkill,
  type SkillImportResolution,
} from "@contextant/core";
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
import { parseConfiguration } from "@contextant/core";
import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
  rememberArchivePath,
} from "./files.js";
import {
  addProject,
  importedProjectsPath,
  registeredProjects,
} from "./project-registry.js";
import { initialize, loadLayer, safePath } from "./workspace.js";

// Leave space for ZIP headers, path names and incompressible content.
export const maxProjectImportBytes = 72 * 1024 * 1024;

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

export function readLegacyProjectArchive(archive: Uint8Array, mode: ResourceMode) {
  const skillFolders = [...builtinSkillSources, ...legacySkillSources];
  function skillPrefix(path: string) {
    return skillFolders.find((source) =>
      path.toLowerCase().startsWith(source + "/"),
    );
  }
  const paths = new Map<string, string>();
  const expected = new Map<string, number>();
  const entryNames = new Set<string>();
  const modes = new Map<string, number>();
  const directories: string[] = [];
  let total = 0;
  let entries = 0;
  try {
    const files = unzipSync(archive, {
      filter(file) {
        const directory = file.name.endsWith("/");
        const segments = (directory ? file.name.slice(0, -1) : file.name).split(
          "/",
        );
        const kind = file.attrs >>> 28;
        if (
          segments.length > 64 ||
          segments.some(
            (segment) =>
              isUnsafeArchiveSegment(segment) ||
              isExcludedArchiveSegment(segment),
          ) ||
          (kind !== 0 && kind !== (directory ? 4 : 8)) ||
          file.attrs & 0x400
        )
          throw new ContextStoreError(
            422,
            "The ZIP contains an unsafe path or unsupported file type.",
          );
        if (++entries > maxArchiveFiles * 2)
          throw new ContextStoreError(
            413,
            "The ZIP contains too many entries.",
          );
        if (entryNames.has(file.name))
          throw new ContextStoreError(422, "Duplicate ZIP entry.");
        entryNames.add(file.name);
        rememberArchivePath(paths, segments, directory);
        const skill = skillPrefix(file.name);
        if (skill ? mode === "context" : mode === "skills") return false;
        if (directory) {
          if (skill && segments.length > 2) directories.push(file.name);
          return false;
        }
        if (
          !skill &&
          file.name !== ".contextant/config.yaml" &&
          !/\.(?:md|markdown)$/i.test(file.name)
        )
          throw new ContextStoreError(
            422,
            "Context ZIP entries must be Markdown or .contextant/config.yaml.",
          );
        if (file.compression === 0 && file.size !== file.originalSize)
          throw new ContextStoreError(
            422,
            "The ZIP has inconsistent file sizes.",
          );
        total += file.originalSize;
        if (expected.size >= maxArchiveFiles || total > maxArchiveBytes)
          throw new ContextStoreError(
            413,
            "The ZIP exceeds 5,000 Markdown files or 64 MiB after extraction.",
          );
        expected.set(file.name, file.originalSize);
        if (skill)
          modes.set(
            canonicalSkillSource + file.name.slice(skill.length),
            (file.attrs >>> 16) & 0o111,
          );
        return true;
      },
    });
    if (!expected.size)
      throw new ContextStoreError(
        422,
        "The ZIP does not contain the selected resources.",
      );
    for (const [name, size] of expected) {
      const bytes = files[name];
      if (!bytes || bytes.byteLength !== size)
        throw new ContextStoreError(
          422,
          "The ZIP has inconsistent file sizes.",
        );
      if (skillResourceHasSecret(bytes))
        throw new ContextStoreError(422, `Possible secret in archive: ${name}`);
      if (!skillPrefix(name)) {
        try {
          const source = decodeMarkdown(bytes);
          if (name === ".contextant/config.yaml") parseConfiguration(source);
          else isPrivateMarkdown(source);
        } catch {
          throw new ContextStoreError(
            422,
            `Check the context encoding or metadata: ${name}`,
          );
        }
      }
    }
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
    for (const [name, bytes] of Object.entries(files)) {
      const prefix = skillPrefix(name);
      const path = prefix
        ? canonicalSkillSource + name.slice(prefix.length)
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
      directories: [...destinationPaths.values()].filter((path) =>
        path.endsWith("/"),
      ),
    };
  } catch (error) {
    if (error instanceof ContextStoreError) throw error;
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

  const { files, directories, modes } = readLegacyProjectArchive(archive, mode);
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
    const contextRoot = join(project, ".contextant");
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
    return await addProject(home, { path: project, name: projectName });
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
