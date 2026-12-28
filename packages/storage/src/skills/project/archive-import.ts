import { decodeMarkdown } from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import {
  digest,
  invalid,
  key,
  order,
  readPackageResources,
  type Resource,
  resourceRevision,
  skillResourceHasSecret,
  stale,
} from "@/skills/package-resources";
import {
  canonicalSkillSource,
  privateSkillRoot,
  settings,
  writableSource,
} from "@/skills/project/discovery";
import { inventory } from "@/skills/project/inventory";
import { configSource, withManagerLock } from "@/skills/project/manager";
import {
  checkResources,
  manifestIssue,
  type Package,
  readPackage,
  renameSkillManifest,
  writePackage,
} from "@/skills/project/package-files";
import { writableCanonicalDirectory } from "@/skills/project/packages";
import {
  parseConfiguration,
  parseSkill,
  renderDiff,
  type SkillImportConflict,
  type SkillImportResolution,
  type SkillImportResult,
} from "@anything2context/core";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  rmdir,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

function duplicateImportName(name: string, reserved: Set<string>) {
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? "-copy" : `-copy-${number}`;
    const candidate =
      name.slice(0, 64 - suffix.length).replace(/-+$/, "") + suffix;
    if (reserved.has(key(candidate))) continue;
    reserved.add(key(candidate));
    return candidate;
  }
}

function reviewImportedReplacement(previous: Package, incoming: Package) {
  const previousManifest = previous.files.find(
    (file) => file.path === "SKILL.md",
  )!;
  const incomingManifest = incoming.files.find(
    (file) => file.path === "SKILL.md",
  )!;
  if (
    previousManifest.bytes.length + incomingManifest.bytes.length > 64 * 1024 ||
    skillResourceHasSecret(previousManifest.bytes)
  )
    throw invalid(
      "The existing manifest cannot be safely previewed. Add a duplicate to continue.",
    );
  const oldFiles = new Map(previous.files.map((file) => [file.path, file]));
  const newFiles = new Map(incoming.files.map((file) => [file.path, file]));
  const files: NonNullable<SkillImportConflict["replacement"]>["files"] = [];
  for (const path of [
    ...new Set([...oldFiles.keys(), ...newFiles.keys()]),
  ].sort(order)) {
    const oldFile = oldFiles.get(path);
    const newFile = newFiles.get(path);
    if (!oldFile) files.push({ path, status: "added" });
    else if (!newFile) files.push({ path, status: "removed" });
    else if (
      oldFile.mode !== newFile.mode ||
      !oldFile.bytes.equals(newFile.bytes)
    )
      files.push({ path, status: "changed" });
  }
  return {
    path: previous.path,
    manifestDiff: renderDiff(
      decodeMarkdown(previousManifest.bytes),
      decodeMarkdown(incomingManifest.bytes),
    ),
    files,
  };
}

async function replaceImportedSkill(
  project: string,
  previous: Package,
  incoming: Package,
) {
  const target = await safePath(project, join(project, previous.path));
  const backupRoot = await safePath(
    project,
    join(project, privateSkillRoot, "skill-backups"),
  );
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const backup = await mkdtemp(join(backupRoot, "replaced-"));
  const staged = join(backup, "incoming");
  const previousPath = join(backup, "original");
  try {
    await writePackage(project, relative(project, staged), incoming);
    const current = await readPackage(project, previous.source, previous.path, {
      files: 0,
      bytes: 0,
    });
    if (resourceRevision(current) !== resourceRevision(previous)) throw stale();
    const siblings = async () =>
      (await readdir(dirname(await safePath(project, target)))).filter(
        (name) => key(name) === key(basename(target)),
      );
    const existing = await siblings();
    if (existing.length !== 1 || existing[0] !== basename(target))
      throw stale();
    await rename(target, previousPath);
    try {
      if ((await siblings()).length) throw stale();
      await rename(await safePath(project, staged), target);
    } catch (error) {
      try {
        if ((await siblings()).length) throw stale();
        await rename(previousPath, target);
      } catch {
        throw invalid(
          `Could not restore ${previous.path}. Its backup is at ${previousPath}.`,
        );
      }
      throw error;
    }
  } finally {
    await rm(staged, { recursive: true, force: true });
    await rmdir(backup).catch(() => undefined);
  }
}

export async function installSkillArchivePackages(
  project: string,
  readArchive: () => {
    files: Map<string, Uint8Array>;
    modes: Map<string, number>;
    directories: string[];
  },
  review?: { resolution: SkillImportResolution; token: string },
): Promise<SkillImportResult> {
  return withManagerLock(project, async () => {
    const archive = readArchive();
    const state = await settings(project);
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    const groups = new Map<
      string,
      { files: Resource[]; directories: string[] }
    >();
    for (const [path, bytes] of archive.files) {
      const parts = path.split("/");
      const destination = parts.slice(0, 3).join("/");
      const group = groups.get(destination) ?? { files: [], directories: [] };
      group.files.push({
        path: parts.slice(3).join("/"),
        bytes: Buffer.from(bytes),
        mode: 0o600 | (archive.modes.get(path) ?? 0),
      });
      groups.set(destination, group);
    }
    for (const directory of archive.directories) {
      const parts = directory.slice(0, -1).split("/");
      const group = groups.get(parts.slice(0, 3).join("/"));
      if (group && parts.length > 3)
        group.directories.push(parts.slice(3).join("/"));
    }
    const occupied = new Map<string, string[]>();
    for (const name of result.destinationNames) {
      const paths = occupied.get(key(name)) ?? [];
      paths.push(canonicalSkillSource + "/" + name);
      occupied.set(key(name), paths);
    }
    const known = new Map<string, Package[]>();
    for (const item of result.packages) {
      const name = key(item.skill.name);
      const matches = known.get(name) ?? [];
      matches.push(item);
      known.set(name, matches);
    }
    const packages = Array.from(groups, ([path, entry]) => {
      const name = basename(path);
      const manifest = entry.files.find((file) => file.path === "SKILL.md")!;
      const text = decodeMarkdown(manifest.bytes);
      const issue = manifestIssue(path, name, text);
      if (issue) throw invalid(issue);
      return {
        path,
        ...entry,
        hash: resourceRevision(entry),
        source: canonicalSkillSource,
        skill: parseSkill(text, path + "/SKILL.md", "project"),
      };
    });
    const configuration = await configSource(project);
    let activation;
    try {
      activation = parseConfiguration(
        configuration.source,
        configuration.format,
      ).skills;
    } catch {
      // Imports that do not replace a skill can still proceed.
    }
    const invalidPaths = new Map<string, string[]>();
    for (const { path } of result.errors) {
      const name = key(basename(path));
      invalidPaths.set(name, [...(invalidPaths.get(name) ?? []), path]);
    }
    const reserved = new Set([
      ...occupied.keys(),
      ...known.keys(),
      ...invalidPaths.keys(),
      ...packages.map((item) => key(item.skill.name)),
      ...Object.keys(activation ?? {}).map(key),
    ]);
    const conflicts: SkillImportConflict[] = [];
    const replacements = new Map<string, Package>();
    const duplicates = new Map<string, string>();
    const conflictRevisions = [];
    const unrecognizedBudget = { files: 0, bytes: 0 };
    for (const pkg of packages) {
      const name = pkg.skill.name;
      const matches = known.get(key(name)) ?? [];
      const occupiedPaths = occupied.get(key(name)) ?? [];
      const unreadable = invalidPaths.get(key(name)) ?? [];
      if (!matches.length && !occupiedPaths.length && !unreadable.length)
        continue;
      const existingPaths = [
        ...new Set([
          ...matches.map((item) => item.path),
          ...unreadable,
          ...occupiedPaths,
        ]),
      ].sort(order);
      const duplicateName = duplicateImportName(name, reserved);
      duplicates.set(pkg.path, duplicateName);
      const conflict: SkillImportConflict = {
        name,
        existingPaths,
        duplicatePath: canonicalSkillSource + "/" + duplicateName,
      };
      const previous = matches[0];
      try {
        if (existingPaths.length !== 1)
          throw invalid("Multiple matches prevent an unambiguous overwrite.");
        if (!previous || basename(previous.path) !== name)
          throw invalid(
            "The existing path is not a valid target for this skill.",
          );
        const target = join(project, previous.path);
        if (
          !writableSource(previous.source, state) ||
          !(await Promise.all([
            access(target, constants.W_OK),
            access(dirname(target), constants.W_OK),
          ]).then(
            () => true,
            () => false,
          ))
        )
          throw invalid("The existing package is read-only.");
        if (!activation)
          throw invalid(
            "Fix the project skill configuration before overwriting.",
          );
        const rule = activation[name];
        if (
          rule?.enabled &&
          rule.version &&
          rule.version !== pkg.skill.metadata.version
        )
          throw invalid(
            "The incoming skill does not match the activated version pin.",
          );
        conflict.replacement = reviewImportedReplacement(previous, pkg);
        replacements.set(pkg.path, previous);
      } catch (error) {
        if (!(error instanceof ContextStoreError)) throw error;
        conflict.overwriteBlocked = error.message;
      }
      conflicts.push(conflict);
      const revisions = new Map(
        matches.map((item) => [item.path, resourceRevision(item)]),
      );
      for (const path of existingPaths) {
        if (revisions.has(path)) continue;
        const target = join(project, path);
        // Inspect occupied entries without following a link at the package path.
        const stat = await lstat(
          join(await safePath(project, dirname(target)), basename(target)),
          { bigint: true },
        ).catch((error) => {
          if (error.code === "ENOENT") throw stale();
          throw error;
        });
        const resources = stat.isDirectory()
          ? await readPackageResources(project, path, unrecognizedBudget).catch(
              () => undefined,
            )
          : undefined;
        revisions.set(
          path,
          JSON.stringify([
            String(stat.ino),
            String(stat.ctimeNs),
            resources && resourceRevision(resources),
          ]),
        );
      }
      conflictRevisions.push([pkg.path, [...revisions]]);
    }
    const token = digest(
      JSON.stringify([
        project,
        state.source,
        configuration,
        packages.map(({ path, hash }) => [path, hash]),
        conflictRevisions,
        conflicts,
      ]),
    );
    if (review && (review.token !== token || !conflicts.length)) throw stale();
    if (conflicts.length && !review) return { conflicts, token };
    if (
      review?.resolution === "overwrite" &&
      replacements.size !== conflicts.length
    )
      throw invalid(
        "Some packages cannot be overwritten. Add duplicates to continue.",
      );
    const copies = packages.map((pkg) => {
      const duplicate = duplicates.get(pkg.path);
      if (review?.resolution === "duplicate" && duplicate) {
        const path = canonicalSkillSource + "/" + duplicate;
        const copy = renameSkillManifest(pkg, duplicate);
        checkResources(copy);
        return { item: copy, path };
      }
      const previous = replacements.get(pkg.path);
      return { item: pkg, path: previous?.path ?? pkg.path, previous };
    });
    if (copies.some((copy) => !copy.previous)) {
      const destination = await writableCanonicalDirectory(project);
      if (
        copies.some(
          (copy) => !copy.previous && destination.has(key(basename(copy.path))),
        )
      )
        throw stale();
    }
    const applied: string[] = [];
    try {
      for (const copy of copies) {
        if (copy.previous) {
          const latest = await configSource(project);
          if (
            latest.source !== configuration.source ||
            latest.format !== configuration.format
          )
            throw stale();
          await replaceImportedSkill(project, copy.previous, copy.item);
        } else await writePackage(project, copy.path, copy.item);
        applied.push(copy.path);
      }
    } catch (error) {
      if (!applied.length && error instanceof ContextStoreError) throw error;
      throw invalid(
        `Import interrupted. Completed: ${applied.join(", ") || "none"}. ${(error as Error).message}`,
      );
    }
    return { imported: applied };
  });
}

import {
  maxProjectImportBytes,
  readLegacyProjectArchive,
} from "@/projects/archive/legacy";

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
