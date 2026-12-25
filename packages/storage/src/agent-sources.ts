import { randomUUID } from "node:crypto";
import { lstat, opendir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, parse, relative, sep } from "node:path";
import { parseYaml, serializeYaml } from "@anything2context/core";
import {
  agentDefinitions,
  agentDirectories,
  detectAgents,
  localAbsolute,
} from "./agent-definitions.js";
import {
  canonicalLocalPath,
  ContextStoreError,
  isExcludedArchiveSegment,
  isMarkdownDiscoveryDirectory,
  isUnsafeArchiveSegment,
  maxArchiveFiles,
  safePath,
  writeFileAtomic,
} from "./files.js";
import {
  inventoryManagedSkills,
  managedDigest,
  managedError,
  managedRelative,
  managedRoot,
  physicalPackageKey,
  skillText,
  validateManagedPackage,
} from "./managed-skills.js";
import {
  contentDigest,
  normalizedDigest,
  type SkillCandidate,
} from "./managed-skill-import.js";
import { withProjectRegistryLock } from "./project-registry.js";
import {
  readPackageResources,
  resourceRevision,
  skillResourceHasSecret,
} from "./project-skills.js";
import { globalSkillDirectory } from "./workspace.js";

type CustomSource = {
  id: string;
  name: string;
  path: string;
  agentIds: string[];
  enabled: boolean;
};
type Source = CustomSource & {
  method: string;
  canonicalPath: string;
  status: string;
  count: number;
  scannedAt?: string;
  diagnostics: Diagnostic[];
};
type Diagnostic = {
  code: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
};
function diagnostic(
  code: string,
  message: string,
  severity: Diagnostic["severity"] = "warning",
): Diagnostic {
  return { code, severity, message };
}
type Location = {
  id: string;
  sourceId: string;
  relativePath: string;
  path: string;
  name: string;
  regularManifest: boolean;
};
const sourceLimit = 32;
const packageLimit = 256;
const key = physicalPackageKey;
const nameKey = (name: string) => name.normalize("NFC").toLowerCase();
const privateDirectory =
  /^\.?(?:sessions?|history|logs?|transcripts?|auth|plugins?|cache)$/i;
const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

function inside(parent: string, child: string) {
  const path = relative(key(parent), key(child));
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

function overlaps(a: string, b: string) {
  return inside(a, b) || inside(b, a);
}

function customFields(input: unknown) {
  const value = input as Partial<CustomSource> | null;
  if (
    !value ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 100 ||
    typeof value.path !== "string" ||
    value.path.includes("\0") ||
    value.path.length > 1024 ||
    !localAbsolute(value.path) ||
    typeof value.enabled !== "boolean" ||
    !Array.isArray(value.agentIds) ||
    value.agentIds.length > 1 ||
    value.agentIds.some(
      (id) =>
        !agentDefinitions.some((agent) => agent.id === id && id !== "shared"),
    )
  )
    throw managedError(
      "Enter a source name, absolute local directory, and optional agent.",
    );
  return {
    name: value.name.trim(),
    path: value.path,
    enabled: value.enabled,
    agentIds: value.agentIds,
  };
}

export function agentSourceLibrary(
  home: string,
  userHome = homedir(),
  env = process.env,
) {
  const automatic = agentDirectories(userHome, env);
  automatic.sort(
    (a, b) => Number(b.method === "shared") - Number(a.method === "shared"),
  );
  const referencePath = (path: string) =>
    process.platform === "win32"
      ? canonicalLocalPath(path).catch(() => path)
      : path;
  const configured = () => safePath(home, join(home, "agent-sources.yaml"));
  async function preferences() {
    const path = await configured();
    const stat = await lstat(path).catch((error) => {
      if (!missing(error)) throw error;
    });
    if (!stat)
      return { custom: [] as CustomSource[], disabled: [] as string[] };
    if (!stat.isFile() || stat.size > 128 * 1024)
      throw managedError("Agent source configuration exceeds its file limits.");
    const value = parseYaml(await readFile(path, "utf8")) as {
      schema_version?: number;
      custom?: CustomSource[];
      disabled?: string[];
    } | null;
    if (
      value?.schema_version !== 1 ||
      !Array.isArray(value.custom) ||
      value.custom.length > sourceLimit ||
      !Array.isArray(value.disabled) ||
      value.disabled.length > automatic.length ||
      value.disabled.some(
        (id) => typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id),
      )
    )
      throw managedError("Invalid agent source configuration.");
    const custom = value.custom.map((entry) => {
      const fields = customFields(entry);
      if (typeof entry.id !== "string" || !/^[a-f0-9-]{36}$/.test(entry.id))
        throw managedError("Invalid custom source identity.");
      return { ...fields, id: entry.id };
    });
    if (new Set(custom.map(({ id }) => id)).size !== custom.length)
      throw managedError("Duplicate custom source identities.");
    return { custom, disabled: value.disabled };
  }

  async function canonical(path: string, custom: boolean) {
    if (!localAbsolute(path))
      throw managedError("Choose an absolute local directory.");
    const folder = await canonicalLocalPath(path);
    const [storage, user] = await Promise.all([
      referencePath(home),
      referencePath(userHome),
    ]);
    if (
      !localAbsolute(folder) ||
      folder === parse(folder).root ||
      inside(folder, user) ||
      (overlaps(folder, storage) &&
        (custom || key(folder) !== key(join(storage, "skills"))))
    )
      throw managedError(
        "Choose a dedicated skills directory outside Anything2Context's storage.",
      );
    const pieces = folder.slice(parse(folder).root.length).split(sep);
    const known = custom
      ? await Promise.all(automatic.map(({ path }) => referencePath(path)))
      : [];
    const agentRoots = known
      .map((path) => parse(path).dir)
      .filter((path) => basename(path) !== ".config");
    if (
      pieces.some(
        (part) =>
          isExcludedArchiveSegment(part) || isUnsafeArchiveSegment(part),
      ) ||
      (custom &&
        agentRoots.some((root) => inside(root, folder)) &&
        !known.some((path) => inside(path, folder))) ||
      (custom && pieces.some((part) => privateDirectory.test(part)))
    )
      throw managedError(
        "Choose a skills directory outside protected agent data.",
      );
    if (
      custom &&
      /^(?:\.agents|\.claude|\.codex|\.cursor|\.gemini|\.copilot|\.config)$/i.test(
        basename(folder),
      )
    )
      throw managedError("Choose the skills subdirectory.");
    if (!(await lstat(folder)).isDirectory())
      throw managedError("Select a skills directory.");
    return folder;
  }

  const automaticId = (path: string) => managedDigest(key(path));

  async function sources() {
    const { custom, disabled } = await preferences();
    const rows: Source[] = [];
    const existing = new Map<string, Source>();
    const definitions = [
      ...automatic.map((source) => {
        const id = automaticId(source.path);
        return { ...source, id, enabled: !disabled.includes(id) };
      }),
      ...custom.map((source) => ({ ...source, method: "custom" })),
    ];
    for (const definition of definitions) {
      const source = {
        ...definition,
        canonicalPath: definition.path,
        status: "Available",
        count: 0,
        diagnostics: [] as Diagnostic[],
      };
      try {
        source.canonicalPath = await canonical(
          source.path,
          source.method === "custom",
        );
        const prior = existing.get(key(source.canonicalPath));
        if (prior && source.method !== "custom") {
          prior.agentIds = [
            ...new Set([...prior.agentIds, ...source.agentIds]),
          ];
          continue;
        }
        if (
          [...existing.values()].some((row) =>
            overlaps(row.canonicalPath, source.canonicalPath),
          )
        )
          throw managedError("This source overlaps another skills root.");
        existing.set(key(source.canonicalPath), source);
      } catch (error) {
        source.status = missing(error) ? "Missing" : "Unavailable";
        if (source.status !== "Missing" || source.method === "custom")
          source.diagnostics.push(
            diagnostic(
              missing(error) ? "source-missing" : "source-unavailable",
              missing(error)
                ? "Directory is missing. Edit the path or reconnect the drive."
                : (error as Error).message,
              "error",
            ),
          );
      }
      rows.push(source);
    }
    return rows;
  }

  async function change(input: {
    id?: string;
    remove?: boolean;
    source?: unknown;
    enabled?: boolean;
  }) {
    await withProjectRegistryLock(home, async () => {
      const config = await preferences();
      const previous = config.custom.find((entry) => entry.id === input.id);
      if (input.source !== undefined) {
        if (input.id && !previous)
          throw new ContextStoreError(404, "Custom source is missing.");
        const fields = customFields(input.source);
        const path = await canonical(fields.path, true).catch(
          (error: Error) => {
            throw managedError(
              missing(error)
                ? "The selected directory does not exist."
                : error.message,
            );
          },
        );
        let entries = 0;
        for await (const entry of await opendir(path)) {
          if (++entries > maxArchiveFiles)
            throw managedError("Select a smaller source directory.");
          if (
            entry.isSymbolicLink() ||
            (!entry.isDirectory() && !entry.isFile()) ||
            isUnsafeArchiveSegment(entry.name)
          )
            throw managedError(
              "The source root contains an unsupported filesystem entry.",
            );
        }
        const reserved = [
          ...automatic,
          ...config.custom.filter((entry) => entry !== previous),
        ];
        const reservedPaths = await Promise.all(
          reserved.map(({ path }) => referencePath(path)),
        );
        if (reservedPaths.some((entry) => overlaps(entry, path)))
          throw managedError(
            "This directory duplicates or overlaps a registered source.",
          );
        if (!previous && config.custom.length >= sourceLimit)
          throw managedError("Too many custom sources.");
        config.custom = [
          ...config.custom.filter((entry) => entry !== previous),
          { ...fields, path, id: previous?.id ?? randomUUID() },
        ];
      } else if (previous && input.remove) {
        config.custom = config.custom.filter((entry) => entry !== previous);
      } else if (typeof input.enabled === "boolean" && !input.remove) {
        if (previous) previous.enabled = input.enabled;
        else {
          const id = input.id;
          if (
            !id ||
            !automatic.some((source) => automaticId(source.path) === id)
          )
            throw new ContextStoreError(404, "Source is missing.");
          config.disabled = config.disabled.filter((entry) => entry !== id);
          if (!input.enabled) config.disabled.push(id);
        }
      } else throw managedError("Invalid source change.");
      config.disabled = config.disabled.filter((id) =>
        automatic.some((source) => automaticId(source.path) === id),
      );
      await writeFileAtomic(
        await configured(),
        serializeYaml({ ...config, schema_version: 1 }),
        0o600,
      );
    });
  }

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
  ) {
    return readPackageResources(
      source.canonicalPath,
      location.relativePath,
      budget,
      { metadataOnly },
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
    managedRelative(file);
    const { location, source } = (await authorized([id]))[0]!;
    const resources = await load(source, location, { files: 0, bytes: 0 });
    const entry = resources.files.find((item) => item.path === file);
    const validation = validateManagedPackage(location.name, resources);
    return {
      files: resources.files.map((item) => item.path),
      directories: resources.directories,
      text:
        entry && !skillResourceHasSecret(entry.bytes)
          ? skillText(entry)
          : undefined,
      bytes: entry?.bytes.length,
      issues: validation.issues.map((issue) => issue.message),
    };
  }

  return { scan, change, preview, candidates };
}
