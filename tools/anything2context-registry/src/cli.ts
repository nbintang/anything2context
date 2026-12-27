import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import {
  catalogSchema,
  catalogSkillSchema,
  registryManifestSchema,
} from "@anything2context/core";
import { snapshot, validateSnapshot } from "./catalog.ts";
import { crawl, discover, sourcesSchema, stateSchema } from "./crawler.ts";
import { curatedCatalog } from "./curated.ts";
import { defaults, github } from "./github.ts";

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function atomic(path: string, content: string, immutable = false) {
  await mkdir(dirname(path), { recursive: true });
  const temp = path + ".tmp-" + randomUUID();
  try {
    await writeFile(temp, content, { flag: "wx" });
    if (!immutable) {
      await rename(temp, path);
    } else {
      try {
        await link(temp, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (!(await readFile(path)).equals(Buffer.from(content)))
          throw new Error(
            "Conflicting content-addressed registry artifact: " + path,
          );
      }
    }
  } finally {
    await rm(temp, { force: true });
  }
}
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

async function main() {
  const {
    positionals: [command = "run"],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", default: ".registry-data" },
      sources: { type: "string", default: "sources/sources.json" },
      limits: { type: "string" },
      baseline: { type: "string", default: "sources/initial-catalog.json" },
      full: { type: "boolean" },
      discover: { type: "boolean" },
      "skip-discovery": { type: "boolean" },
    },
  });
  const root = resolve(values.output);
  const publicPath = (path: string) => join(root, "registry", path);
  const statePath = join(root, "state.json");
  const manifestPath = publicPath("manifest.json");
  const config = sourcesSchema.parse(await readJson(values.sources));
  if (command === "schemas") {
    for (const [name, schema] of Object.entries({
      manifest: registryManifestSchema,
      catalog: catalogSchema,
      skill: catalogSkillSchema,
      sources: sourcesSchema,
    }))
      await atomic(
        join(root, "schemas", name + ".schema.json"),
        json(z.toJSONSchema(schema)),
      );
    return;
  }
  if (command === "validate") {
    const manifest = registryManifestSchema.parse(await readJson(manifestPath));
    const expected = manifest.artifacts[0];
    const checked = validateSnapshot(
      manifest,
      await readFile(publicPath(expected.path)),
    );
    const checksums = await readJson(publicPath("checksums.json"));
    if (JSON.stringify(checksums) !== JSON.stringify(checked.artifacts))
      throw new Error("Catalog checksum listing does not match the manifest.");
    console.log(json(checked.statistics).trim());
    return;
  }
  if (command !== "run" && command !== "discover" && command !== "publish")
    throw new Error("Unknown registry command.");
  const empty = { schema_version: 1 as const, sources: [], nextDiscovery: 0 };
  const previous =
    command === "publish"
      ? empty
      : stateSchema.parse(
          await readJson(statePath).catch((error) => {
            if (error.code !== "ENOENT") throw error;
            return { schema_version: 1, sources: [], nextDiscovery: 0 };
          }),
        );
  const limitFields = Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [
      key,
      z
        .number()
        .int()
        .min(key === "retries" ? 0 : 1)
        .max(key === "requests" ? 4000 : value * 4),
    ]),
  ) as Record<keyof typeof defaults, z.ZodNumber>;
  const limitsSchema = z.strictObject(limitFields);
  const limits = limitsSchema.parse({
    ...defaults,
    ...(command === "publish"
      ? { durationMs: 360_000, bytes: 512 * 1024 * 1024 }
      : {}),
    ...(values.limits
      ? z.record(z.string(), z.unknown()).parse(JSON.parse(values.limits))
      : {}),
  });
  if (limits.pageSize > 100)
    throw new Error("Discovery page size exceeds GitHub's limit.");
  const api = github(limits, { token: process.env.GITHUB_TOKEN });
  const now = new Date().toISOString();
  if (command === "publish") {
    const baseline = catalogSchema.parse(await readJson(values.baseline));
    const entries = await curatedCatalog(
      config,
      baseline.skills,
      api,
      limits,
      now,
    );
    const { catalog, manifest } = snapshot(entries, now);
    validateSnapshot(manifest, Buffer.from(catalog));
    await atomic(publicPath(manifest.artifacts[0].path), catalog, true);
    await atomic(publicPath("checksums.json"), json(manifest.artifacts));
    await atomic(manifestPath, json(manifest));
    console.log(
      json({
        ...manifest.statistics,
        catalogVersion: manifest.catalogVersion,
      }).trim(),
    );
    return;
  }
  const discovery = await discover(
    config,
    previous,
    api,
    limits,
    now,
    !values["skip-discovery"] &&
      (command === "discover" ||
        values.discover ||
        previous.sources.length === 0),
  );
  if (command === "discover") {
    await atomic(statePath, json(discovery.state));
    console.log(
      json({
        repositories: discovery.state.sources.length,
        requests: api.requests,
        metrics: api.metrics,
        diagnostics: discovery.diagnostics,
      }).trim(),
    );
    return;
  }
  const { state, attempted } = await crawl(
    config,
    discovery.state,
    api,
    limits,
    now,
    !!values.full,
    async (progress) => atomic(statePath, json(stateSchema.parse(progress))),
  );
  const entries = state.sources.flatMap(({ skills }) => skills);
  await atomic(statePath, json(stateSchema.parse(state)));
  if (!entries.length)
    throw new Error(
      "Crawl produced no publishable skills. Prior snapshot retained.",
    );
  const { catalog, manifest } = snapshot(entries, now);
  validateSnapshot(manifest, Buffer.from(catalog));
  const prior = await readJson(manifestPath).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (
    registryManifestSchema.safeParse(prior).data?.catalogVersion !==
    manifest.catalogVersion
  ) {
    await atomic(publicPath(manifest.artifacts[0].path), catalog, true);
    await atomic(publicPath("checksums.json"), json(manifest.artifacts));
    await atomic(manifestPath, json(manifest));
  }
  console.log(
    json({
      discovered: state.sources.length,
      newRepositories: state.sources.length - previous.sources.length,
      successfullyCrawled: attempted.filter(({ status }) =>
        ["indexed", "unchanged", "no supported skills"].includes(status),
      ).length,
      failed: attempted
        .filter(({ status }) =>
          ["failed", "rate limited", "unavailable"].includes(status),
        )
        .map(({ repository, status, diagnostic }) => ({
          repository,
          status,
          diagnostic,
        })),
      invalidPackages: attempted.reduce((sum, { invalid }) => sum + invalid, 0),
      requests: api.requests,
      metrics: api.metrics,
      discoveryDiagnostics: discovery.diagnostics,
      ...manifest.statistics,
      catalogBytes: manifest.artifacts[0].size,
      catalogVersion: manifest.catalogVersion,
    }).trim(),
  );
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Registry run failed.",
  );
  process.exitCode = 1;
});
