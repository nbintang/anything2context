import { contextEnvironment } from "./context-home.js";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  gitCommit,
  maxCatalogBytes,
  maxRegistryManifestBytes,
  readRegistryCatalog,
  registryManifestSchema,
  registrySchemaVersion,
  type RegistrySelection,
  type RegistryStatus,
} from "@anything2context/core";
import {
  ContextStoreError,
  readBoundedBody,
  safePath,
  writeFileAtomic,
} from "./files.js";
import { managedDigest } from "./managed-skills.js";
import {
  buildRegistrySearch,
  registryIndexVersion,
} from "./registry-search.js";

const publicRegistry = "https://nbintang.github.io/anything2context/registry/";
const defaultFreshnessMs = 24 * 60 * 60_000;
const failureBackoffMs = 60_000;
const cacheHeaderBytes = maxRegistryManifestBytes + 1024;

type RegistrySource = { directory: string } | { base: URL };
type Cache = {
  manifest: NonNullable<RegistryStatus["manifest"]>;
  lastSynchronized: string;
  validator?: { source: string; etag: string };
  search: ReturnType<typeof buildRegistrySearch>;
};

function registrySource(env = process.env): RegistrySource {
  const newer =
    env.A2C_DEV_REGISTRY_DIR !== undefined ||
    env.A2C_DEV_REGISTRY_URL !== undefined;
  const directory = newer
    ? env.A2C_DEV_REGISTRY_DIR
    : contextEnvironment("DEV_REGISTRY_DIR", env);
  if (directory) return { directory };
  const url = newer
    ? env.A2C_DEV_REGISTRY_URL
    : contextEnvironment("DEV_REGISTRY_URL", env);
  if (url) {
    const base = new URL(url);
    if (
      base.protocol !== "http:" ||
      base.hostname !== "127.0.0.1" ||
      base.username ||
      base.password ||
      base.hash ||
      base.search ||
      !base.pathname.endsWith("/")
    )
      throw new Error(
        "Development registry URL must use http://127.0.0.1 and end with a slash.",
      );
    return { base };
  }
  return { base: new URL(publicRegistry) };
}

function validEtag(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 256 &&
    /^(?:W\/)?"[\x21\x23-\x7e]*"$/.test(value)
  );
}

async function readFileBounded(path: string, limit: number) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    if (size > limit) throw new Error("Registry file exceeds size limits.");
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        size - offset,
        offset,
      );
      if (!bytesRead) throw new Error("Registry file changed while reading.");
      offset += bytesRead;
    }
    const extra = await file.read(Buffer.alloc(1), 0, 1, size);
    if (extra.bytesRead)
      throw new Error("Registry file changed while reading.");
    return bytes;
  } finally {
    await file.close();
  }
}

class RegistrySyncError extends Error {
  constructor(
    readonly state: RegistryStatus["state"],
    message: string,
    readonly retryAt?: number,
  ) {
    super(message);
  }
}

function parseManifest(raw: Uint8Array) {
  const data: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(raw),
  );
  if (
    data &&
    typeof data === "object" &&
    "schemaVersion" in data &&
    data.schemaVersion !== registrySchemaVersion
  )
    throw new RegistrySyncError(
      "Schema incompatible",
      "This catalog requires a newer or compatible Anything2Context version.",
    );
  const manifest = registryManifestSchema.safeParse(data);
  if (!manifest.success)
    throw new Error("Registry manifest failed validation.");
  return manifest.data;
}

export function discoverRegistry(
  home: string,
  options: {
    env?: NodeJS.ProcessEnv;
    fetcher?: typeof fetch;
    freshnessMs?: number;
  } = {},
) {
  let source: RegistrySource | undefined;
  let state: RegistryStatus["state"] = "Not synchronized";
  let diagnostic: string | undefined;
  try {
    source = registrySource(options.env);
  } catch (error) {
    state = "Registry unavailable";
    diagnostic = (error as Error).message;
  }
  const sourceConfigured = source !== undefined;
  const freshnessMs = options.freshnessMs ?? defaultFreshnessMs;
  const fetcher = options.fetcher ?? fetch;
  const cachePath = () =>
    safePath(home, join(home, "cache", "discover.snapshot"));
  let cache: Cache | undefined;
  let loaded: Promise<void> | undefined;
  let job: Promise<void> | undefined;
  let nextCheck = 0;
  let alreadyCurrent = false;
  let rateLimitedUntil = 0;

  function load() {
    return (loaded ??= (async () => {
      try {
        const bytes = await readFileBounded(
          await cachePath(),
          maxCatalogBytes + cacheHeaderBytes,
        );
        const split = bytes.indexOf(10);
        if (split < 0 || split > cacheHeaderBytes)
          throw new Error("Invalid catalog cache.");
        const header = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, split),
          ),
        );
        const manifest = registryManifestSchema.parse(header.manifest);
        const lastSynchronized = header.lastSynchronized;
        if (
          typeof lastSynchronized !== "string" ||
          !Number.isFinite(Date.parse(lastSynchronized))
        )
          throw new Error("Invalid catalog cache time.");
        const catalog = bytes.subarray(split + 1);
        const skills = readRegistryCatalog(
          manifest,
          catalog,
          managedDigest(catalog),
        );
        cache = {
          manifest,
          lastSynchronized,
          validator:
            validEtag(header.validator?.etag) &&
            source &&
            "base" in source &&
            header.validator.source === source.base.href
              ? { source: source.base.href, etag: header.validator.etag }
              : undefined,
          search: buildRegistrySearch(skills),
        };
        state = "Local index ready";
        nextCheck =
          Math.min(Date.parse(lastSynchronized), Date.now()) + freshnessMs;
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
        )
          return;
        diagnostic =
          "The local catalog could not be loaded. Sync to rebuild it.";
      }
    })());
  }

  async function fetchRemote(
    base: URL,
    path: string,
    signal: AbortSignal,
    etag?: string,
  ) {
    const url = new URL(path, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
      throw new Error("Invalid registry artifact URL.");
    let response: Response;
    try {
      response = await fetcher(url, {
        signal,
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        headers: etag ? { "If-None-Match": etag } : undefined,
      });
    } catch {
      throw new RegistrySyncError("Offline", "Could not reach the registry.");
    }
    if (response.status === 304 && etag) return response;
    if (!response.ok) {
      await response.body?.cancel();
      const retry = response.headers.get("retry-after");
      const retryAt = retry
        ? /^\d+$/.test(retry)
          ? Date.now() + Number(retry) * 1000
          : Date.parse(retry)
        : undefined;
      if (response.status === 429)
        throw new RegistrySyncError(
          "Synchronization failed",
          "The registry rate-limited this request.",
          Number.isFinite(retryAt) ? retryAt : Date.now() + failureBackoffMs,
        );
      if (response.status >= 300 && response.status < 400)
        throw new Error("Registry redirects are unsupported.");
      throw new RegistrySyncError(
        "Registry unavailable",
        "Registry HTTP " + response.status + ".",
      );
    }
    return response;
  }

  async function fetchArtifact(
    path: string,
    limit: number,
    signal: AbortSignal,
  ) {
    if (!source)
      throw new RegistrySyncError(
        "Registry unavailable",
        "No registry endpoint is configured.",
      );
    if ("directory" in source) {
      try {
        return await readFileBounded(
          await safePath(source.directory, join(source.directory, path)),
          limit,
        );
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
        )
          throw new RegistrySyncError(
            "Registry unavailable",
            "The configured registry directory is unavailable.",
          );
        throw error;
      }
    }
    return readBoundedBody(
      await fetchRemote(source.base, path, signal),
      limit,
      "Registry artifact exceeds size limits.",
    );
  }

  async function cachedBytes(path: string, prior: Cache) {
    const bytes = await readFileBounded(
      path,
      maxCatalogBytes + cacheHeaderBytes,
    ).catch(() => undefined);
    if (!bytes) return;
    const split = bytes.indexOf(10);
    if (split < 0 || split > cacheHeaderBytes) return;
    try {
      const header = JSON.parse(bytes.subarray(0, split).toString("utf8"));
      if (
        JSON.stringify(registryManifestSchema.parse(header.manifest)) !==
          JSON.stringify(prior.manifest) ||
        header.lastSynchronized !== prior.lastSynchronized
      )
        return;
    } catch {
      return;
    }
    const catalog = bytes.subarray(split + 1);
    const artifact = prior.manifest.artifacts[0];
    if (
      catalog.byteLength === artifact.size &&
      managedDigest(catalog) === artifact.sha256
    )
      return catalog;
  }

  async function startSync() {
    if (!source) {
      if (!cache) state = "Registry unavailable";
      return;
    }
    if (job) return job;
    if (Date.now() < rateLimitedUntil) return;
    state = "Synchronizing";
    alreadyCurrent = false;
    diagnostic = undefined;
    job = (async () => {
      try {
        const signal = AbortSignal.timeout(30_000);
        const path = await cachePath();
        const prior = cache;
        const saved = prior ? await cachedBytes(path, prior) : undefined;
        const response =
          "base" in source
            ? await fetchRemote(
                source.base,
                "manifest.json",
                signal,
                saved ? prior?.validator?.etag : undefined,
              )
            : undefined;
        const manifest =
          response?.status === 304
            ? prior!.manifest
            : parseManifest(
                response
                  ? await readBoundedBody(
                      response,
                      maxRegistryManifestBytes,
                      "Registry manifest exceeds size limits.",
                    )
                  : await fetchArtifact(
                      "manifest.json",
                      maxRegistryManifestBytes,
                      signal,
                    ),
              );
        const etag = response?.headers.get("etag");
        const validator =
          response?.status === 304
            ? prior?.validator
            : "base" in source && validEtag(etag)
              ? { source: source.base.href, etag }
              : undefined;
        const unchanged =
          prior?.manifest.catalogVersion === manifest.catalogVersion;
        if (prior && !unchanged) state = "Update available";
        if (prior?.manifest.statistics.skills && !manifest.statistics.skills)
          throw new Error(
            "Cannot replace the cached catalog with an empty catalog.",
          );
        if (unchanged && prior) {
          // The content version identifies both the artifact bytes and its validated statistics.
          if (
            JSON.stringify(manifest.artifacts) !==
              JSON.stringify(prior.manifest.artifacts) ||
            JSON.stringify(manifest.statistics) !==
              JSON.stringify(prior.manifest.statistics)
          )
            throw new Error(
              "Registry manifest conflicts with the cached catalog version.",
            );
          const artifact = manifest.artifacts[0];
          const catalog =
            saved ??
            (await fetchArtifact(artifact.path, artifact.size, signal));
          if (
            catalog.byteLength !== artifact.size ||
            managedDigest(catalog) !== artifact.sha256
          )
            throw new Error("Invalid catalog checksum or size.");
          cache = await save(
            path,
            {
              manifest,
              lastSynchronized: new Date().toISOString(),
              validator,
              search: prior.search,
            },
            catalog,
          );
        } else {
          const artifact = manifest.artifacts[0];
          const bytes = await fetchArtifact(
            artifact.path,
            artifact.size,
            signal,
          );
          const skills = readRegistryCatalog(
            manifest,
            bytes,
            managedDigest(bytes),
          );
          const search = buildRegistrySearch(skills);
          cache = await save(
            path,
            {
              manifest,
              lastSynchronized: new Date().toISOString(),
              validator,
              search,
            },
            bytes,
          );
        }
        state = "Local index ready";
        alreadyCurrent = unchanged;
        rateLimitedUntil = 0;
        nextCheck = Date.now() + freshnessMs;
      } catch (error) {
        state =
          error instanceof RegistrySyncError
            ? error.state
            : "Synchronization failed";
        diagnostic =
          error instanceof RegistrySyncError
            ? error.message
            : error instanceof ContextStoreError
              ? error.message
              : error instanceof SyntaxError
                ? "The registry sent invalid JSON."
                : error instanceof Error &&
                    /^(?:Registry|Invalid catalog|Catalog statistics|Cannot replace|Cached catalog)/.test(
                      error.message,
                    )
                  ? error.message
                  : "The registry catalog could not be validated or saved.";
        const retryAt =
          error instanceof RegistrySyncError ? (error.retryAt ?? 0) : 0;
        rateLimitedUntil = Number.isFinite(retryAt) ? retryAt : 0;
        nextCheck = Math.max(
          Date.now() + failureBackoffMs,
          Number.isFinite(retryAt) ? retryAt : 0,
        );
      }
    })().finally(() => {
      job = undefined;
    });
    return job;
  }

  async function save(path: string, next: Cache, catalog: Uint8Array) {
    const { manifest, lastSynchronized, validator } = next;
    const header = Buffer.from(
      JSON.stringify({ manifest, lastSynchronized, validator }) + "\n",
    );
    await writeFileAtomic(path, Buffer.concat([header, catalog]), 0o600);
    return next;
  }

  function status(): RegistryStatus {
    return {
      state,
      alreadyCurrent,
      diagnostic,
      sourceConfigured,
      indexVersion: registryIndexVersion,
      manifest: cache?.manifest,
      lastSynchronized: cache?.lastSynchronized,
    };
  }

  return {
    async sync() {
      await load();
      return startSync();
    },
    async open() {
      await load();
      if (
        !job &&
        Date.now() >= nextCheck &&
        (source || state === "Not synchronized")
      )
        void startSync();
      return { status: status(), search: cache?.search };
    },
    status,
    async entry(selection: RegistrySelection) {
      await load();
      const { id, commit } = selection;
      if (
        typeof id !== "string" ||
        id.length > 560 ||
        typeof commit !== "string" ||
        !gitCommit.test(commit)
      )
        throw new ContextStoreError(400, "Invalid catalog package reference.");
      const entry = cache?.search.get(id);
      if (!cache || !entry || entry.source.commit !== commit)
        throw new ContextStoreError(
          412,
          "The catalog entry changed. Refresh Discover and select it again.",
        );
      return { entry, catalogVersion: cache.manifest.catalogVersion };
    },
  };
}
