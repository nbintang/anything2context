import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { canonicalLocalPath, safePath } from "@/filesystem/paths";
import {
  packageFileResult,
  selectedResource,
  type SkillFileRequest,
} from "@/skills/file-preview";
import { readPackageResources } from "@/skills/package-resources";
import {
  globalSkillDirectory,
  globalSkillManifests,
} from "@/skills/configured-source";
import { managedOrganization } from "@/skills/managed/metadata";
import {
  fold,
  managedDigest,
  managedError,
  managedRelative,
  managedRoot,
  physicalPackageKey,
} from "@/skills/managed/paths";
import {
  type SkillResources,
  limit,
  validateManagedPackage,
} from "@/skills/managed/validation";
import { parseSkill } from "@anything2context/core";
import { lstat, readFile, readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

export async function inventoryManagedSkills(home: string) {
  const root = await managedRoot(home);
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  if (entries.length > maxArchiveFiles)
    throw managedError("Too many entries in the managed skills directory.");
  const names = new Map<string, number>();
  for (const entry of entries)
    names.set(fold(entry.name), (names.get(fold(entry.name)) ?? 0) + 1);
  const rows = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const name = entry.name;
    const row = { id: managedDigest("managed:" + name), name, directory: name };
    try {
      if (
        isUnsafeArchiveSegment(name) ||
        isExcludedArchiveSegment(name) ||
        names.get(fold(name)) !== 1
      )
        throw managedError("Unsafe or conflicting package directory.");
      const folder = await safePath(root, join(root, name));
      const files: SkillResources["files"] = [];
      const directories: string[] = [];
      let bytes = 0;
      let modified = 0;
      let entryCount = 0;
      async function walk(current: string, prefix = "") {
        const names = new Set<string>();
        for (const child of await readdir(current)) {
          const path = managedRelative(prefix + child);
          if (names.has(fold(child)))
            throw managedError("Conflicting file spelling: " + path);
          names.add(fold(child));
          const full = await safePath(folder, join(folder, path));
          const stat = await lstat(full, { bigint: true });
          modified = Math.max(modified, Number(stat.mtimeMs));
          entryCount += 1;
          if (entryCount > maxArchiveFiles * 2 || bytes > maxArchiveBytes)
            throw managedError("Package exceeds inventory limits.");
          if (stat.isDirectory()) {
            directories.push(path);
            await walk(full, path + "/");
          } else if (stat.isFile()) {
            bytes += Number(stat.size);
            if (files.length >= maxArchiveFiles || bytes > maxArchiveBytes)
              throw managedError("Package exceeds inventory limits.");
            const data =
              path === "SKILL.md" && stat.size <= limit
                ? await readFile(full)
                : Buffer.alloc(0);
            files.push({ path, bytes: data, mode: Number(stat.mode & 0o777n) });
          } else throw managedError("Unsupported package resource: " + path);
        }
      }
      await walk(folder);
      const validation = validateManagedPackage(
        name,
        { files, directories },
        false,
      );
      const metadata = await managedOrganization(home, name);
      rows.push({
        ...row,
        ...metadata,
        status: validation.status,
        issues: validation.issues,
        description: validation.skill?.description,
        version: validation.skill?.metadata.version,
        license: validation.skill?.metadata.license,
        bytes,
        fileCount: files.length,
        classification: files.some((file) => file.path === "SKILL.md")
          ? files.length > 1 || directories.length
            ? "package"
            : "standalone"
          : "unsupported",
        modified: modified ? new Date(modified).toISOString() : undefined,
      });
    } catch (error) {
      rows.push({
        ...row,
        status: "invalid",
        issues: [
          {
            severity: "error",
            code: "inventory",
            message: (error as Error).message,
            package: name,
          },
        ],
      });
    }
  }
  return rows;
}

export async function inventoryConfiguredSkills(
  home: string,
  projectPackages: string[] = [],
) {
  const root = await globalSkillDirectory(home);
  if (!root) return [];
  const canonicalRoot = await canonicalLocalPath(root);
  const managed = await canonicalLocalPath(await managedRoot(home));
  if (relative(managed, canonicalRoot) === "") return [];

  const projectPaths =
    process.platform === "win32"
      ? await Promise.all(
          projectPackages.map((path) =>
            canonicalLocalPath(path).catch(() => path),
          ),
        )
      : projectPackages;
  const seen = new Set(projectPaths.map(physicalPackageKey));
  const rows = [];
  for (const manifest of await globalSkillManifests(root)) {
    const folder = dirname(manifest);
    const relativeFolder = relative(root, folder);
    const canonicalFolder = join(canonicalRoot, relativeFolder);
    const managedPath = relative(managed, canonicalFolder);
    const managedPackage =
      managedPath &&
      !managedPath.includes(sep) &&
      managedPath !== ".." &&
      !isAbsolute(managedPath);
    const key = physicalPackageKey(canonicalFolder);
    if (managedPackage || seen.has(key)) continue;
    seen.add(key);
    const path = relativeFolder.split(sep).join("/");
    const row = {
      // Preview IDs use the configured path spelling.
      id: "external:" + managedDigest(physicalPackageKey(folder)),
      external: true,
      name: folder.split(sep).at(-1)!,
      origin: { type: "configured", source: "Configured source", path },
    };
    try {
      const file = await safePath(root, manifest);
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > limit)
        throw managedError("SKILL.md exceeds the preview limit.");
      const skill = parseSkill(
        decodeMarkdown(await readFile(file)),
        path,
        "global",
      );
      rows.push({
        ...row,
        name: skill.name,
        description: skill.description,
        version: skill.metadata.version,
        status: "not validated",
        issues: [],
      });
    } catch (error) {
      rows.push({
        ...row,
        status: "invalid",
        issues: [{ message: (error as Error).message }],
      });
    }
  }
  return rows;
}

export async function previewConfiguredSkill(
  home: string,
  id: string,
  request: SkillFileRequest,
) {
  const selected = selectedResource(request);
  const root = await globalSkillDirectory(home);
  if (root) {
    for (const manifest of await globalSkillManifests(root)) {
      if (
        "external:" + managedDigest(physicalPackageKey(dirname(manifest))) !==
        id
      )
        continue;
      const resources = await readPackageResources(
        root,
        relative(root, dirname(manifest)),
        { files: 0, bytes: 0 },
        { metadataOnly: false },
        selected,
      );
      return packageFileResult(resources, request);
    }
  }
  throw new ContextStoreError(404, "Configured skill is missing.");
}
