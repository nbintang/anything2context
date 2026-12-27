import { safePath } from "@/filesystem/paths";
import { digest, invalid, key, stale } from "@/skills/package-resources";
import {
  canonicalSkillSource,
  list,
  settings,
  skillLocation,
} from "@/skills/project/discovery";
import {
  identicalGroups,
  inventory,
  selectedPackages,
  selectInventoryPackages,
} from "@/skills/project/inventory";
import {
  type Package,
  checkResources,
  readPackage,
  writePackage,
} from "@/skills/project/package-files";
import { lstat, mkdir, readdir } from "node:fs/promises";
import { basename, join } from "node:path";

export async function exportSkillPackages(
  project: string,
  includePrivate = false,
  selectedPaths?: unknown,
) {
  const requested = list(selectedPaths);
  const state = requested && (await settings(project));
  const budget = { files: 0, bytes: 0 };
  const packages =
    requested && state
      ? await Promise.all(
          requested.map(async (path) => {
            const { source, name } = skillLocation(path, state);
            const pkg = await readPackage(project, source, path, budget);
            if (pkg.skill.name !== name)
              throw invalid(
                `Fix the package identity before exporting: ${path}`,
              );
            return pkg;
          }),
        )
      : await selectedPackages(project);
  return skillArchiveResources(packages, includePrivate);
}

export async function portableProjectSkillPackages(
  project: string,
  includePrivate = false,
) {
  const { policy } = await settings(project);
  const managed = await inventory(project, [], false, [canonicalSkillSource]);
  const selected =
    !policy && managed.detected.length
      ? selectInventoryPackages(managed)
      : await selectedPackages(project);
  const packages = new Map<string, Package>();
  const warnings = managed.errors.map(
    ({ path, error }) => path + " — " + error,
  );
  for (const source of managed.detected)
    if (source.error) warnings.push(source.path + " — " + source.error);
  for (const [name, group] of identicalGroups(managed.packages)) {
    if (group.every(({ hash }) => hash === group[0]!.hash))
      packages.set(name, group[0]!);
    else warnings.push("Conflicting managed skill packages omitted: " + name);
  }
  const selectedNames = new Set<string>();
  for (const item of selected) {
    const local = packages.get(item.skill.name);
    if (local && local.hash !== item.hash) {
      warnings.push(
        "Kept the managed skill package and excluded its conflicting external source: " +
          item.path,
      );
      continue;
    }
    packages.set(item.skill.name, item);
    selectedNames.add(item.skill.name);
  }
  return {
    ...skillArchiveResources([...packages.values()], includePrivate),
    selectedNames,
    hasPolicy: Boolean(policy),
    warnings,
  };
}

function skillArchiveResources(packages: Package[], includePrivate: boolean) {
  let skipped = 0;
  const omitted: { name: string; reason: "private" | "unsafe" }[] = [];
  const resources = packages.flatMap((item) => {
    if (item.skill.metadata.visibility === "private" && !includePrivate) {
      omitted.push({ name: item.skill.name, reason: "private" });
      return [];
    }
    try {
      checkResources(item);
    } catch {
      skipped++;
      omitted.push({ name: item.skill.name, reason: "unsafe" });
      return [];
    }
    const base = canonicalSkillSource + "/" + item.skill.name + "/";
    return [
      ...item.directories.map((directory) => ({
        path: base + directory + "/",
        bytes: Buffer.alloc(0),
        mode: 0o755,
        modified: 0,
        directory: true,
      })),
      ...item.files.map((file) => ({
        path: base + file.path,
        bytes: file.bytes,
        mode: file.mode,
        modified: file.modified ?? 0,
        directory: false,
      })),
    ];
  });
  return { resources, skipped, omitted };
}

export async function distributeProjectSkills(
  project: string,
  destination: string,
  includePrivate = false,
  reviewed?: string,
) {
  const target = await safePath(destination);
  if (!(await lstat(target)).isDirectory())
    throw invalid("Choose an existing destination project directory.");
  const { packages, detected, destinationNames } = await inventory(target, []);
  if (
    detected.some(
      (source) => source.path === canonicalSkillSource && source.error,
    )
  )
    throw invalid("The canonical skills destination is unavailable.");
  const copies: { item: Package; path: string }[] = [];
  const conflicts: string[] = [];
  const identical: string[] = [];
  for (const item of await selectedPackages(project)) {
    if (!includePrivate && item.skill.metadata.visibility === "private")
      continue;
    checkResources(item);
    const existing = packages.filter(
      (candidate) =>
        candidate.source === canonicalSkillSource &&
        candidate.skill.name === item.skill.name,
    );
    const path = canonicalSkillSource + "/" + item.skill.name;
    if (existing.length === 1 && existing[0]!.hash === item.hash)
      identical.push(existing[0]!.path);
    else if (
      existing.length ||
      destinationNames.some((name) => key(name) === key(item.skill.name))
    )
      conflicts.push(path);
    else copies.push({ item, path });
  }
  const token = digest(
    JSON.stringify([
      project,
      target,
      includePrivate,
      destinationNames,
      packages.map((item) => [item.path, item.hash]),
      conflicts,
      identical,
      copies.map(({ item, path }) => [
        item.path,
        path,
        item.hash,
        item.files.map((file) => file.mode),
      ]),
    ]),
  );
  const preview = {
    destination: join(target, canonicalSkillSource),
    token,
    conflicts,
    identical,
    copies: copies.map(({ item, path }) => ({
      source: item.path,
      destination: join(target, path),
      files: item.files.map((file) => file.path),
    })),
  };
  if (reviewed === undefined) return preview;
  if (reviewed !== token) throw stale();
  if (conflicts.length)
    throw invalid("Resolve destination skill conflicts before exporting.");
  const applied: string[] = [];
  if (copies.length) {
    const folder = await safePath(target, join(target, canonicalSkillSource));
    await mkdir(folder, { recursive: true });
    try {
      for (const { item, path } of copies) {
        if (
          (await readdir(folder)).some(
            (name) => key(name) === key(basename(path)),
          )
        )
          throw stale();
        await writePackage(target, path, item);
        applied.push(path);
      }
    } catch (error) {
      throw invalid(
        `Skill export interrupted. Copied: ${applied.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  return { ...preview, applied };
}
