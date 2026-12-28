import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { isMarkdownDiscoveryDirectory } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  legacyPreview,
  packageFileResult,
  selectedResource,
  type SkillFileRequest,
} from "@/skills/file-preview";
import { detectAgents } from "@/skills/agent-sources/detection";
import {
  diagnostic,
  inside,
  key,
  missing,
  privateDirectory,
  sourcePreferences,
  type Diagnostic,
  type Source,
} from "@/skills/agent-sources/preferences";
import { globalSkillDirectory } from "@/skills/configured-source";
import {
  contentDigest,
  normalizedDigest,
  type SkillCandidate,
} from "@/skills/managed/import-export";
import { inventoryManagedSkills } from "@/skills/managed/inventory";
import {
  managedDigest,
  managedError,
  managedRelative,
  managedRoot,
} from "@/skills/managed/paths";
import { validateManagedPackage } from "@/skills/managed/validation";
import {
  readPackageResources,
  resourceRevision,
  skillResourceHasSecret,
} from "@/skills/package-resources";
import { opendir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative, sep } from "node:path";

type Location = {
  id: string;
  sourceId: string;
  relativePath: string;
  path: string;
  name: string;
  regularManifest: boolean;
};

const packageLimit = 256;

const nameKey = (name: string) => name.normalize("NFC").toLowerCase();

export function agentSourceLibrary(
  home: string,
  userHome = homedir(),
  env = process.env,
) {
  const { sources, change, referencePath } = sourcePreferences(
    home,
    userHome,
    env,
  );

  async function discover(source: Source) {
    const locations: Location[] = [];
    let entries = 0;
    async function walk(path: string, depth = 0) {
      if (depth > 12 || locations.length >= packageLimit)
        throw managedError(
          "Scan limit reached. Register a narrower skills directory.",
        );
      await safePath(source.canonicalPath, path);
      for await (const entry of await opendir(path)) {
        if (++entries > maxArchiveFiles)
          throw managedError("Source entry limit reached.");
        if (entry.name === "SKILL.md") {
          if (locations.length >= packageLimit)
            throw managedError(
              "Package limit reached. Register a narrower skills directory.",
            );
          locations.push({
            id: managedDigest(key(path)),
            sourceId: source.id,
            relativePath: relative(source.canonicalPath, path),
            path,
            name: basename(path),
            regularManifest: entry.isFile(),
          });
          continue;
        }
        if (
          (entry.name.startsWith(".") && entry.name !== ".system") ||
          privateDirectory.test(entry.name) ||
          isExcludedArchiveSegment(entry.name)
        )
          continue;
        if (
          entry.isSymbolicLink() ||
          isUnsafeArchiveSegment(entry.name) ||
          (!entry.isDirectory() && !entry.isFile())
        ) {
          if (source.diagnostics.length < 12)
            source.diagnostics.push(
              diagnostic(
                "unsupported-entry",
                "Skipped unsupported entry: " + entry.name,
              ),
            );
          continue;
        }
        if (entry.isDirectory()) {
          try {
            await walk(join(path, entry.name), depth + 1);
          } catch (error) {
            if (locations.length >= packageLimit || entries > maxArchiveFiles)
              throw error;
            if (source.diagnostics.length < 12)
              source.diagnostics.push(
                diagnostic("scan-incomplete", (error as Error).message),
              );
          }
        }
      }
    }
    try {
      await walk(source.canonicalPath);
    } catch (error) {
      source.diagnostics.push(
        diagnostic("scan-incomplete", (error as Error).message),
      );
      if (!entries && !locations.length) source.status = "Unavailable";
    }
    return locations;
  }

  async function load(
    source: Source,
    location: Location,
    budget: { bytes: number; files: number },
    metadataOnly = false,
    preview?: ReturnType<typeof selectedResource>,
  ) {
    return readPackageResources(
      source.canonicalPath,
      location.relativePath,
      budget,
      { metadataOnly },
      preview,
    ).catch((error: Error) => {
      if (error instanceof ContextStoreError) throw error;
      throw managedError(
        missing(error)
          ? "A package file is missing. Rescan the source."
          : error.message,
      );
    });
  }

  const snapshots = new Map<
    string,
    { source: Source; locations: Location[] }
  >();
  let locations = new Map<string, Location>();
  let scanning = false;
  async function ownership(projectPaths: string[]) {
    const owned = new Set(
      (await Promise.all(projectPaths.map(referencePath))).map(key),
    );
    const managed = await inventoryManagedSkills(home);
    const root = await referencePath(await managedRoot(home));
    for (const row of managed) owned.add(key(join(root, row.directory)));
    const configuredPath = await globalSkillDirectory(home);
    const configured = configuredPath && (await referencePath(configuredPath));
    return {
      managed,
      has: ({ path, regularManifest }: Location) =>
        owned.has(key(path)) ||
        Boolean(
          regularManifest &&
          configured &&
          key(configured) !== key(root) &&
          inside(configured, path) &&
          relative(configured, path)
            .split(sep)
            .every(isMarkdownDiscoveryDirectory),
        ),
    };
  }

  async function scan(
    projectPaths: string[],
    only?: string,
    projectUnavailable = false,
  ) {
    if (scanning)
      throw new ContextStoreError(
        412,
        "A source scan is running. Try again shortly.",
      );
    scanning = true;
    try {
      const agents = await detectAgents(userHome, env);
      const rows = await sources();
      if (only && !rows.some((row) => row.id === only))
        throw new ContextStoreError(404, "Source is missing.");
      const scannedAt = new Date().toISOString();
      const inventory = projectUnavailable
        ? undefined
        : await ownership(projectPaths).catch(() => undefined);
      const next = new Map<string, Location>();
      const packages = [];
      const groups = new Map<string, number>();
      const bySource = new Map<string, Location[]>();
      for (const source of rows) {
        if (!source.enabled || source.status !== "Available") {
          snapshots.delete(source.id);
          continue;
        }
        const previous =
          only && only !== source.id ? snapshots.get(source.id) : undefined;
        const cached =
          previous &&
          key(previous.source.canonicalPath) === key(source.canonicalPath)
            ? previous
            : undefined;
        const found = cached?.locations ?? (await discover(source));
        if (cached) {
          source.diagnostics = cached.source.diagnostics;
          source.status = cached.source.status;
        }
        source.scannedAt = cached?.source.scannedAt ?? scannedAt;
        source.count = found.length;
        snapshots.set(source.id, { source, locations: found });
        bySource.set(source.id, found);
        for (const location of found) {
          const name = nameKey(location.name);
          groups.set(name, (groups.get(name) ?? 0) + 1);
        }
      }
      const managedBudget = { files: 0, bytes: 0 };
      const managedDigests = new Map<
        string,
        { digest: string; normalized?: string } | undefined
      >();
      async function managedContent(name: string) {
        if (!managedDigests.has(name)) {
          const result = await readPackageResources(
            await managedRoot(home),
            name,
            managedBudget,
          )
            .then((resources) => ({
              digest: contentDigest(resources),
              normalized: normalizedDigest(resources),
            }))
            .catch(() => undefined);
          managedDigests.set(name, result);
        }
        return managedDigests.get(name);
      }
      const grouped = new Map<
        string,
        {
          hash: string;
          item: { importStatus: string; diagnostics: Diagnostic[] };
        }[]
      >();
      for (const source of rows) {
        const found = bySource.get(source.id) ?? [];
        const digestBudget = { files: 0, bytes: 0 };
        for (const location of found) {
          if (next.has(location.id)) continue;
          next.set(location.id, location);
          const already = inventory?.has(location);
          const imports = (inventory?.managed ?? []).filter(
            (row) =>
              "origin" in row &&
              row.origin?.source === source.canonicalPath &&
              row.origin.path === location.relativePath.split(sep).join("/"),
          );
          const sameName = inventory?.managed.find(
            (row) => nameKey(row.directory) === nameKey(location.name),
          );
          const distinctSources = (groups.get(nameKey(location.name)) ?? 0) > 1;
          const base = {
            ...location,
            agentIds: source.agentIds,
            sourceName: source.name,
          };
          const initial = already
            ? "Already managed"
            : !inventory
              ? "Unknown"
              : sameName
                ? "Conflict"
                : "Not imported";
          try {
            const budget = { files: 0, bytes: 0 };
            const resources = await load(source, location, budget, true);
            const manifest = resources.files.find(
              (file) => file.path === "SKILL.md",
            );
            if (manifest && skillResourceHasSecret(manifest.bytes))
              throw managedError("Possible secret in SKILL.md.");
            const validation = validateManagedPackage(
              location.name,
              resources,
              false,
            );
            const modified = Math.max(
              0,
              ...resources.files.map((file) => file.modified ?? 0),
            );
            const diagnostics: Diagnostic[] = validation.issues;
            const item = {
              ...base,
              description: validation.skill?.description.slice(0, 2048),
              validation: validation.status,
              diagnostics,
              fileCount: resources.files.length,
              bytes: budget.bytes,
              modified: modified ? new Date(modified).toISOString() : undefined,
              digest: undefined as string | undefined,
              importStatus: initial,
              managedName: undefined as string | undefined,
            };
            if (
              validation.status !== "invalid" &&
              (distinctSources || (!already && (imports.length || sameName)))
            ) {
              try {
                const complete = await load(source, location, digestBudget);
                const hash = contentDigest(complete);
                item.digest = resourceRevision(complete);
                if (!already && imports.length) {
                  const normalized = normalizedDigest(complete);
                  const matching = imports.filter(
                    (row) =>
                      "origin" in row && row.origin?.digest === item.digest,
                  );
                  item.importStatus = matching.length
                    ? "Conflict"
                    : "Source modified";
                  for (const row of matching) {
                    const current = await managedContent(row.directory);
                    if (!current) item.importStatus = "Unknown";
                    else if (
                      current.digest === hash ||
                      (normalized && normalized === current.normalized)
                    ) {
                      item.importStatus = "Imported";
                      item.managedName = row.directory;
                      break;
                    }
                  }
                } else if (
                  !already &&
                  sameName &&
                  (await managedContent(sameName.directory))?.digest === hash
                ) {
                  item.importStatus = "Already managed";
                  item.managedName = sameName.directory;
                }
                if (distinctSources) {
                  const name = nameKey(location.name);
                  const group = grouped.get(name) ?? [];
                  group.push({ hash, item });
                  grouped.set(name, group);
                }
              } catch {
                item.diagnostics.push(
                  diagnostic(
                    "comparison-incomplete",
                    "Content comparison unavailable. Inspect the package or narrow the source.",
                  ),
                );
                if (!already) item.importStatus = "Unknown";
              }
            }
            packages.push(item);
          } catch (error) {
            packages.push({
              ...base,
              validation: "invalid",
              diagnostics: [
                diagnostic(
                  "package-unavailable",
                  (error as Error).message,
                  "error",
                ),
              ],
              importStatus: already ? initial : "Unknown",
            });
          }
        }
      }
      for (const group of grouped.values()) {
        for (const { hash, item } of group) {
          const same = group.filter((entry) => entry.hash === hash).length > 1;
          const different = group.some((entry) => entry.hash !== hash);
          if (same)
            item.diagnostics.push(
              diagnostic(
                "identical-content",
                "Identical package content exists in another source.",
              ),
            );
          if (different) {
            item.diagnostics.push(
              diagnostic(
                "name-conflict",
                "Another source has the same name with different content.",
              ),
            );
            if (item.importStatus === "Not imported")
              item.importStatus = "Conflict";
          }
        }
      }
      for (const id of snapshots.keys())
        if (!rows.some((row) => row.id === id)) snapshots.delete(id);
      locations = next;
      return {
        agents,
        sources: rows,
        packages,
        scannedAt,
        diagnostics: inventory
          ? []
          : [
              "My Skills could not be checked. Imports require a successful inventory check.",
            ],
      };
    } finally {
      scanning = false;
    }
  }

  async function authorized(ids: string[]) {
    if (
      !ids.length ||
      ids.length > packageLimit ||
      new Set(ids).size !== ids.length
    )
      throw managedError("Choose up to 256 distinct packages.");
    const available = await sources();
    return ids.map((id) => {
      const location = locations.get(id);
      const source = available.find((entry) => entry.id === location?.sourceId);
      if (
        !location ||
        !source?.enabled ||
        source.status !== "Available" ||
        join(source.canonicalPath, location.relativePath) !== location.path
      )
        throw new ContextStoreError(
          412,
          "Source changed. Rescan and select the packages again.",
        );
      return { location, source };
    });
  }

  async function candidates(ids: string[], projectPaths: string[]) {
    const owned = await ownership(projectPaths);
    const result: SkillCandidate[] = [];
    const budget = { files: 0, bytes: 0 };
    for (const { location, source } of await authorized(ids)) {
      if (owned.has({ ...location, regularManifest: true }))
        throw managedError("A selected package already belongs to My Skills.");
      const resources = await load(source, location, budget);
      result.push({
        id: location.id,
        name: location.name,
        resources,
        origin: {
          type: source.method === "custom" ? "custom-source" : "agent-source",
          source: source.canonicalPath,
          path: location.relativePath.split(sep).join("/"),
          sourceId: source.id,
          agentIds: source.agentIds,
          digest: resourceRevision(resources),
        },
      });
    }
    return result;
  }

  async function preview(id: string, file: string) {
    return legacyPreview(await resource(id, { file }));
  }

  async function resource(id: string, request: SkillFileRequest) {
    const file = request.file;
    managedRelative(file);
    const selected = selectedResource(request);
    const { location, source } = (await authorized([id]))[0]!;
    const resources = await load(
      source,
      location,
      { files: 0, bytes: 0 },
      false,
      selected,
    );
    return packageFileResult(resources, request);
  }

  return { scan, change, preview, resource, candidates };
}
