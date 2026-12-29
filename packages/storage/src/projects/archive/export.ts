import { portableInstructions } from "@/instructions/index";
import { applicationFile } from "@/filesystem/application-file";
import { projectContextSources } from "@/context/sources";
import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
  rememberArchivePath,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { skillSourcePaths } from "@/skills/project/discovery";
import { exportSkillPackages } from "@/skills/project/distribution";
import {
  contextDirectory,
  legacyContextDirectory,
  projectContextHome,
  resolveContextHome,
} from "@/workspace/context-home";
import {
  configurationHasSecrets,
  nativeInstruction,
  legacyPrivateMarkdown,
  convertYamlConfiguration,
  parseConfiguration,
  scanSecrets,
} from "@anything2context/core";
import { type Zippable, zipSync } from "fflate";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";

export function projectArchiveName(project: string): string {
  const name = basename(project)
    .replace(/[^a-z0-9_-]+/gi, "-")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
  return `${name || "project"}-context.zip`;
}

export type ResourceMode = "context" | "skills" | "both" | "instructions";

export async function createProjectArchive(
  project: string,
  options: {
    exclude?: readonly string[];
    mode?: ResourceMode;
    includeInstructions?: boolean;
    home?: string;
    skillPaths?: unknown;
  } = {},
) {
  const root = await safePath(project);
  const files: Zippable = Object.create(null);
  const paths = new Map<string, string>();
  const excluded = options.exclude ?? [];
  const contextRoot = projectContextHome(root);
  const { canonical, legacy } =
    options.mode === "skills"
      ? { canonical: [], legacy: [] }
      : await projectContextSources(contextRoot);
  const contexts = new Map(
    canonical.map((path) => [
      path,
      contextDirectory + "/" + relative(contextRoot, path).split(sep).join("/"),
    ]),
  );
  const current = new Set(contexts.values());
  for (const path of legacy) {
    const normalized =
      ".a2c/" +
      relative(join(contextRoot, "context"), path).split(sep).join("/");
    if (!current.has(normalized))
      contexts.set(
        path,
        options.mode
          ? normalized
          : contextDirectory +
              "/" +
              relative(contextRoot, path).split(sep).join("/"),
      );
  }
  const skillPaths =
    options.mode === "skills"
      ? new Set<string>()
      : await skillSourcePaths(root);
  const configFile =
    options.mode &&
    options.mode !== "skills" &&
    (await applicationFile(root, join(contextRoot, "config.toml")));
  let scanned = 0;
  let readBytes = 0;
  let skippedSecrets = 0;
  let skippedSkillPackages = 0;

  function limit() {
    return new ContextStoreError(
      413,
      "Project download exceeds 5,000 files or 64 MiB.",
    );
  }

  async function walk(dir: string) {
    const entries = await readdir(await safePath(root, dir), {
      withFileTypes: true,
    });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isExcludedArchiveSegment(entry.name))
        continue;
      const path = join(dir, entry.name);
      const relativeName = relative(root, path).split(sep).join("/");
      if (entry.isDirectory()) {
        if (
          [contextDirectory, legacyContextDirectory].includes(
            relativeName.toLowerCase(),
          ) &&
          path !== contextRoot
        )
          continue;
        if (skillPaths.has(relativeName.normalize("NFC").toLowerCase()))
          continue;
        if (!excluded.some((other) => relative(path, other) === ""))
          await walk(path);
        continue;
      }
      const insideContext = relativeName
        .toLowerCase()
        .startsWith(basename(contextRoot).toLowerCase() + "/");
      const config = configFile && path === configFile.sourcePath;
      const native = !insideContext && nativeInstruction(relativeName);
      if (
        !entry.isFile() ||
        (native && (native.local || Boolean(options.includeInstructions))) ||
        (!config && !/\.(?:md|markdown)$/i.test(entry.name)) ||
        (!contexts.has(path) && !config && (insideContext || options.mode)) ||
        entry.name.toLowerCase() === "skill.md"
      )
        continue;
      const name = config
        ? contextDirectory + "/config.toml"
        : (contexts.get(path) ?? relativeName);
      const segments = name.split("/");
      if (segments.some(isUnsafeArchiveSegment))
        throw new ContextStoreError(422, `Unsafe archive path: ${name}`);
      if (++scanned > maxArchiveFiles) throw limit();
      const file = await safePath(root, path);
      const stat = await lstat(file, { bigint: true });
      if (!stat.isFile()) continue;
      const available = maxArchiveBytes - readBytes;
      if (stat.size > available) throw limit();
      const handle = await open(file, "r");
      let bytes: Buffer;
      try {
        const opened = await handle.stat({ bigint: true });
        // Some Windows runtimes omit the volume serial in path-based stats.
        const sameDevice =
          stat.dev === opened.dev ||
          (process.platform === "win32" &&
            stat.dev === 0n &&
            stat.ino !== 0n &&
            stat.birthtimeNs === opened.birthtimeNs);
        if (!opened.isFile() || !sameDevice || stat.ino !== opened.ino)
          throw new ContextStoreError(
            412,
            `File changed while preparing download: ${name}`,
          );
        if (opened.size > available) throw limit();
        bytes = Buffer.allocUnsafe(Number(opened.size));
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await handle.read(
            bytes,
            offset,
            bytes.length - offset,
            null,
          );
          if (!bytesRead)
            throw new ContextStoreError(
              412,
              `File changed while preparing download: ${name}`,
            );
          offset += bytesRead;
        }
        const current = await handle.stat({ bigint: true });
        if (current.size !== opened.size || current.mtimeNs !== opened.mtimeNs)
          throw new ContextStoreError(
            412,
            `File changed while preparing download: ${name}`,
          );
      } finally {
        await handle.close();
      }
      readBytes += bytes.byteLength;
      let source: string;
      try {
        source = decodeMarkdown(bytes);
      } catch {
        throw new ContextStoreError(
          422,
          `Save this Markdown as UTF-8 or UTF-16 with a BOM before exporting: ${name}`,
        );
      }
      if (native) {
        try {
          if (legacyPrivateMarkdown(source)) { skippedSecrets++; continue; }
        } catch { skippedSecrets++; continue; }
      }
      if (scanSecrets(source).length) {
        skippedSecrets++;
        continue;
      }
      if (config) {
        try {
          parseConfiguration(source, configFile.format);
          if (configurationHasSecrets(source, configFile.format)) {
            skippedSecrets++;
            continue;
          }
          if (configFile.format === "yaml") {
            source = convertYamlConfiguration(source, "config.toml");
            if (scanSecrets(source).length) {
              skippedSecrets++;
              continue;
            }
            bytes = Buffer.from(source);
          }
        } catch {
          throw new ContextStoreError(
            422,
            "Could not export configuration: " + name,
          );
        }
      }
      rememberArchivePath(paths, segments);
      files[name] = bytes;
    }
  }

  if (options.mode !== "skills" && options.mode !== "instructions")
    await walk(options.mode ? contextRoot : root);
  if (options.mode === "instructions" || options.includeInstructions) {
    const instructions = await portableInstructions(options.home ?? resolveContextHome(), root);
    skippedSecrets += instructions.omitted;
    for (const file of instructions.documents) {
      readBytes += file.bytes.length;
      if (++scanned > maxArchiveFiles || readBytes > maxArchiveBytes) throw limit();
      rememberArchivePath(paths, file.path.split("/"));
      files[file.path] = file.bytes;
    }
  }
  if (options.mode === "skills" || options.mode === "both") {
    const { resources, skipped } = await exportSkillPackages(
      project,
      options.skillPaths,
    );
    skippedSkillPackages = skipped;
    for (const file of resources) {
      readBytes += file.bytes.length;
      if (++scanned > maxArchiveFiles || readBytes > maxArchiveBytes)
        throw limit();
      rememberArchivePath(
        paths,
        file.path.replace(/\/$/, "").split("/"),
        file.directory,
      );
      files[file.path] = [
        file.bytes,
        { attrs: ((file.directory ? 0o040000 : 0o100000) | file.mode) << 16 },
      ];
    }
  }
  if (!paths.size)
    throw new ContextStoreError(
      422,
      (options.mode
        ? "No files are eligible for download."
        : "No Markdown files are eligible for download.") +
        (skippedSecrets + skippedSkillPackages
          ? ` ${skippedSecrets + skippedSkillPackages} may contain secrets.`
          : ""),
    );
  return {
    zip: zipSync(files, { level: 1, mtime: new Date(2000, 0, 1) }),
    skippedSecrets,
    skippedSkillPackages,
  };
}
