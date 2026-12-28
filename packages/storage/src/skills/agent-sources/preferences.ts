import { applicationFile } from "@/filesystem/application-file";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { canonicalLocalPath, safePath } from "@/filesystem/paths";
import { withProjectRegistryLock } from "@/projects/registry/lock";
import {
  agentDefinitions,
  agentDirectories,
  localAbsolute,
} from "@/skills/agent-sources/definitions";
import {
  managedDigest,
  managedError,
  physicalPackageKey,
} from "@/skills/managed/paths";
import { parseConfigurationData, serializeToml } from "@anything2context/core";
import { randomUUID } from "node:crypto";
import { lstat, opendir, readFile } from "node:fs/promises";
import { basename, isAbsolute, join, parse, relative, sep } from "node:path";

type CustomSource = {
  id: string;
  name: string;
  path: string;
  agentIds: string[];
  enabled: boolean;
};

export type Source = CustomSource & {
  method: string;
  canonicalPath: string;
  status: string;
  count: number;
  scannedAt?: string;
  diagnostics: Diagnostic[];
};

export type Diagnostic = {
  code: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
};

export function diagnostic(
  code: string,
  message: string,
  severity: Diagnostic["severity"] = "warning",
): Diagnostic {
  return { code, severity, message };
}

const sourceLimit = 32;

export const key = physicalPackageKey;

export const privateDirectory =
  /^\.?(?:sessions?|history|logs?|transcripts?|auth|plugins?|cache)$/i;

export const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

export function inside(parent: string, child: string) {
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

export function sourcePreferences(
  home: string,
  userHome: string,
  env: NodeJS.ProcessEnv,
) {
  const automatic = agentDirectories(userHome, env);
  automatic.sort(
    (a, b) => Number(b.method === "shared") - Number(a.method === "shared"),
  );
  const referencePath = (path: string) =>
    process.platform === "win32"
      ? canonicalLocalPath(path).catch(() => path)
      : path;
  const configured = () => safePath(home, join(home, "agent-sources.toml"));
  async function preferences() {
    const file = await applicationFile(home, await configured());
    const path = file.sourcePath ?? file.path;
    const stat = await lstat(path).catch((error) => {
      if (!missing(error)) throw error;
    });
    if (!stat)
      return { custom: [] as CustomSource[], disabled: [] as string[] };
    if (!stat.isFile() || stat.size > 128 * 1024)
      throw managedError("Agent source configuration exceeds its file limits.");
    const value = parseConfigurationData(
      await readFile(path, "utf8"),
      file.format,
    ) as {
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
        serializeToml({ ...config, schema_version: 1 }),
        0o600,
      );
    });
  }
  return { sources, change, referencePath };
}
