import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { discoverRegistry } from "../src/skills/registry/discover.js";
import { buildRegistrySearch } from "../src/skills/registry/search.js";
import {
  digest,
  snapshot,
} from "../../../tools/anything2context-registry/src/catalog.ts";
import { fixtureSkill, fixtureTime } from "./registry-fixture.js";

const env = { A2C_DEV_REGISTRY_URL: "http://127.0.0.1:3210/registry/" };
function transport(initial: ReturnType<typeof snapshot>) {
  let built = initial;
  let change:
    | ((path: string) => Response | undefined | Promise<Response | undefined>)
    | undefined;
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    expect(url.origin).toBe("http://127.0.0.1:3210");
    expect(options).toMatchObject({ redirect: "manual", credentials: "omit" });
    requests.push(url.pathname);
    return (
      (await change?.(url.pathname)) ??
      (url.pathname.endsWith("/manifest.json")
        ? Response.json(built.manifest)
        : new Response(built.catalog))
    );
  };
  return {
    fetcher,
    requests,
    use(next: ReturnType<typeof snapshot>) {
      built = next;
    },
    change(next?: typeof change) {
      change = next;
    },
  };
}

it("synchronizes once, skips unchanged downloads, updates atomically and keeps offline search", async () => {
  const home = await mkdtemp(join(tmpdir(), "anything2context-registry-test-"));
  try {
    const remote = transport(snapshot([fixtureSkill()], fixtureTime));
    const registry = discoverRegistry(home, { env, fetcher: remote.fetcher });
    expect((await registry.open()).status.state).toBe("Synchronizing");
    await Promise.all([registry.sync(), registry.sync()]);
    expect(remote.requests).toHaveLength(2);
    expect(registry.status().state).toBe("Local index ready");
    await registry.sync();
    expect(remote.requests).toHaveLength(3);
    remote.use(snapshot([fixtureSkill(), fixtureSkill(1)], fixtureTime));
    await registry.sync();
    const active = registry.status().manifest!;
    expect(active.statistics.skills).toBe(2);
    const cachePath = join(home, "cache", "discover.snapshot");
    const cache = await readFile(cachePath);
    const offline = discoverRegistry(home, {
      env,
      freshnessMs: 0,
      fetcher: async () => {
        throw new Error("Offline");
      },
    });
    expect(
      (await offline.open()).search?.browse({ q: "fronend" }, []).rows[0]?.name,
    ).toBe("frontend-design");
    await offline.sync();
    expect(offline.status()).toMatchObject({
      state: "Offline",
      manifest: active,
    });
    expect(await readFile(cachePath)).toEqual(cache);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("uses the public endpoint, persists scoped ETags and repairs damaged caches", async () => {
  const home = await mkdtemp(join(tmpdir(), "anything2context-registry-etag-"));
  try {
    const built = snapshot([fixtureSkill()], fixtureTime);
    const cachePath = join(home, "cache", "discover.snapshot");
    const validators: (string | null)[] = [];
    let artifacts = 0;
    const fetcher: typeof fetch = async (input, options) => {
      const url = new URL(String(input));
      expect(url.href).toMatch(
        /^https:\/\/nbintang\.github\.io\/anything2context\/registry\//,
      );
      expect(options?.credentials).toBe("omit");
      const headers = new Headers(options?.headers);
      expect(headers.has("Authorization")).toBe(false);
      if (url.pathname.endsWith("/manifest.json")) {
        const etag = headers.get("If-None-Match");
        validators.push(etag);
        return etag === '"catalog"'
          ? new Response(null, { status: 304 })
          : Response.json(built.manifest, { headers: { ETag: '"catalog"' } });
      }
      artifacts++;
      return new Response(built.catalog);
    };
    const registry = discoverRegistry(home, { env: {}, fetcher });
    await registry.sync();
    const restarted = discoverRegistry(home, { env: {}, fetcher });
    const search = (await restarted.open()).search;
    await restarted.sync();
    expect(restarted.status().alreadyCurrent).toBe(true);
    expect((await restarted.open()).search).toBe(search);
    expect(artifacts).toBe(1);
    await writeFile(cachePath, "damaged");
    await restarted.sync();
    expect(artifacts).toBe(2);
    expect(validators).toEqual([null, '"catalog"', null]);
    expect((await restarted.open()).search).toBe(search);
    const override = discoverRegistry(home, {
      env,
      fetcher: async (input, options) => {
        expect(new URL(String(input)).origin).toBe("http://127.0.0.1:3210");
        expect(new Headers(options?.headers).get("If-None-Match")).toBeNull();
        return Response.json(built.manifest);
      },
    });
    await override.sync();
    expect(override.status().alreadyCurrent).toBe(true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("rejects incompatible, invalid, interrupted, oversized, redirected and corrupted updates", async () => {
  const home = await mkdtemp(join(tmpdir(), "anything2context-registry-test-"));
  try {
    const initial = snapshot([fixtureSkill()], fixtureTime);
    const update = snapshot([fixtureSkill(), fixtureSkill(1)], fixtureTime);
    const remote = transport(initial);
    const registry = discoverRegistry(home, { env, fetcher: remote.fetcher });
    await registry.sync();
    const active = registry.status().manifest;
    const cachePath = join(home, "cache", "discover.snapshot");
    const originalCache = await readFile(cachePath);
    remote.use(update);
    const manifest = (path: string) => path.endsWith("/manifest.json");
    const artifact = (path: string) => path.endsWith("/catalog.json");
    const badCatalog = update.catalog.replace(
      '"provider":"github"',
      '"provider":"custom"',
    );
    const maliciousVersion = digest(badCatalog);
    for (const [change, state] of [
      [
        (path: string) =>
          manifest(path)
            ? Response.json({ ...update.manifest, schemaVersion: 2 })
            : undefined,
        "Schema incompatible",
      ],
      [
        (path: string) =>
          manifest(path) ? Response.json({ artifacts: [] }) : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          manifest(path)
            ? Response.json({
                ...update.manifest,
                artifacts: [
                  {
                    ...update.manifest.artifacts[0],
                    path: "http://127.0.0.1:8000/private",
                  },
                ],
              })
            : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          artifact(path)
            ? new Response(update.catalog.replace("React", "Reect"))
            : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          artifact(path)
            ? new Response("z".repeat(update.manifest.artifacts[0].size + 1))
            : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          artifact(path)
            ? new Response(
                new ReadableStream({
                  start(controller) {
                    controller.enqueue(new Uint8Array([5]));
                    controller.error(new Error("connection interrupted"));
                  },
                }),
              )
            : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          artifact(path) ? Response.redirect("https://example.com") : undefined,
        "Synchronization failed",
      ],
      [
        (path: string) =>
          manifest(path)
            ? Response.json({
                ...update.manifest,
                catalogVersion: maliciousVersion,
                artifacts: [
                  {
                    path: "snapshots/" + maliciousVersion + "/catalog.json",
                    sha256: maliciousVersion,
                    size: Buffer.byteLength(badCatalog),
                  },
                ],
              })
            : new Response(badCatalog),
        "Synchronization failed",
      ],
    ] as const) {
      remote.change(change);
      await registry.sync();
      expect(registry.status()).toMatchObject({ manifest: active, state });
      expect(await readFile(cachePath)).toEqual(originalCache);
    }
    remote.change();
    remote.use(snapshot([], fixtureTime));
    await registry.sync();
    expect(registry.status()).toMatchObject({
      manifest: active,
      state: "Synchronization failed",
    });
    expect(await readFile(cachePath)).toEqual(originalCache);
    const unsafe = discoverRegistry(home, {
      env: { A2C_DEV_REGISTRY_URL: "http://169.254.169.254/" },
      fetcher: async () => {
        throw new Error("must not fetch");
      },
    });
    await unsafe.sync();
    expect(unsafe.status().sourceConfigured).toBe(false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

it("ranks exact names first and applies full-text, prefix, fuzzy, facets and pagination", () => {
  const skills = Array.from({ length: 30 }, (_, i) => fixtureSkill(i));
  const index = buildRegistrySearch(skills);
  expect(index.browse({ q: "FRONTEND-DESIGN" }, []).rows[0]?.name).toBe(
    "frontend-design",
  );
  expect(
    index.browse(
      {
        q: "front",
        category: "Design",
        repository: "owner/skills",
        tag: "react",
        license: "MIT",
      },
      [],
    ).total,
  ).toBe(1);
  expect(index.browse({ q: "react interfaec" }, []).rows[0]?.name).toBe(
    "frontend-design",
  );
  expect(
    index.browse({ q: "automation", page: "2", sort: "stars" }, []).rows,
  ).toHaveLength(5);
  expect(index.browse({ imported: "Unknown" }).total).toBe(30);
  expect(index.browse({ imported: "Not imported" }, []).total).toBe(30);
  expect(() => index.browse({ page: "-1" })).toThrow(
    "Invalid catalog search filters.",
  );
});

const benchmarkOutput = process.env.A2C_BENCHMARK_REGISTRY;
if (benchmarkOutput) {
  it(
    "benchmarks synthetic catalog synchronization and search",
    { timeout: 120_000 },
    async () => {
      const report = [];
      for (const count of [1_000, 10_000, 50_000]) {
        const home = await mkdtemp(
          join(tmpdir(), "anything2context-registry-bench-"),
        );
        try {
          const skills = Array.from({ length: count }, (_, index) =>
            fixtureSkill(index),
          );
          const built = snapshot(skills, fixtureTime);
          global.gc?.();
          const heap = process.memoryUsage().heapUsed;
          const start = performance.now();
          const index = buildRegistrySearch(skills);
          const buildMs = performance.now() - start;
          const samples = Array.from({ length: 35 }, (_, n) => {
            const query =
              n % 3 === 0
                ? "frontnd"
                : n % 3 === 1
                  ? "automation integration"
                  : "tool-" + n;
            const begin = performance.now();
            index.browse({ q: query }, []);
            return performance.now() - begin;
          }).sort((a, b) => a - b);
          global.gc?.();
          const heapDeltaBytes = process.memoryUsage().heapUsed - heap;
          const registry = discoverRegistry(home, {
            env,
            fetcher: transport(built).fetcher,
          });
          const syncStart = performance.now();
          await registry.sync();
          const syncMs = performance.now() - syncStart;
          expect(registry.status().state).toBe("Local index ready");
          report.push({
            count,
            catalogBytes: Buffer.byteLength(built.catalog),
            gzipBytes: gzipSync(built.catalog).byteLength,
            cacheBytes: (await stat(join(home, "cache", "discover.snapshot")))
              .size,
            buildMs,
            searchMedianMs: samples[17],
            searchP95Ms: samples[33],
            heapDeltaBytes,
            syncMs,
          });
        } finally {
          await rm(home, { recursive: true, force: true });
        }
      }
      if (benchmarkOutput !== "1")
        await writeFile(
          benchmarkOutput,
          JSON.stringify(report, null, 2) + "\n",
          {
            flag: "wx",
          },
        );
      console.log(JSON.stringify(report));
    },
  );
}
