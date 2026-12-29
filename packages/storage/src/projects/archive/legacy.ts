import {
  decodeMarkdown,
  rememberArchivePath,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { type ResourceMode } from "@/projects/archive/export";
import { skillResourceHasSecret } from "@/skills/package-resources";
import {
  builtinSkillSources,
  canonicalSkillSource,
  legacySkillSources,
} from "@/skills/project/discovery";
import {
  contextDirectory,
  legacyContextDirectory,
} from "@/workspace/context-home";
import {
  convertYamlConfiguration,
  nativeInstruction, portableInstruction, legacyPrivateMarkdown,
  parseConfiguration,
  parseSkill,
} from "@anything2context/core";
import {
  maxArchiveDownloadBytes,
  maxArchiveFileBytes,
  readSkillZip,
  ZipError,
} from "@anything2context/core/skill-zip";

export const maxProjectImportBytes = maxArchiveDownloadBytes;

export function readLegacyProjectArchive(
  archive: Uint8Array,
  mode: ResourceMode | "managed",
  includeInstructions = false,
) {
  const contextConfig = (name: string) =>
    [contextDirectory, legacyContextDirectory].some(
      (folder) =>
        name === folder + "/config.yaml" || name === folder + "/config.toml",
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
        if (mode !== "managed") {
          const native = !directory && nativeInstruction(name);
          if (native) return portableInstruction(name) && (mode === "instructions" || includeInstructions);
          if (mode === "instructions") return false;
        }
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
            "Context ZIP entries must be Markdown or .a2c/config.toml.",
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
          if (nativeInstruction(name) && legacyPrivateMarkdown(source))
            throw new Error("Private instruction.");
          if (contextConfig(name))
            parseConfiguration(
              source,
              name.endsWith(".yaml") ? "yaml" : "toml",
            );
        } catch {
          throw new ContextStoreError(
            422,
            `Check the context encoding or metadata: ${name}`,
          );
        }
      }
    }
    if (mode === "managed") return { files: contents, directories, modes };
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
      const normalized = prefix
        ? canonicalSkillSource + name.slice(prefix.length)
        : name.startsWith(legacyContextDirectory + "/")
          ? contextDirectory + name.slice(legacyContextDirectory.length)
          : name;
      const yaml = contextConfig(name) && name.endsWith(".yaml");
      const path = yaml ? normalized.replace(/\.yaml$/, ".toml") : normalized;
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
      if (yaml) {
        try {
          const source = convertYamlConfiguration(
            decodeMarkdown(bytes),
            "config.toml",
          );
          if (skillResourceHasSecret(Buffer.from(source))) throw new Error();
          output.set(path, Buffer.from(source));
        } catch {
          throw new ContextStoreError(
            422,
            "Could not convert configuration in " + name,
          );
        }
      } else output.set(path, bytes);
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
