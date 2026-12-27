import { zipSync } from "fflate";
import { readFile } from "node:fs/promises";
import { catalogSchema } from "@anything2context/core";
import { curatedCatalog } from "../src/curated.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readSkillZip } from "@anything2context/core/skill-zip";
import { catalogSkillSchema } from "@anything2context/core";
import { digest, snapshot, validateSnapshot } from "../src/catalog.ts";
import { crawl, discover, sourcesSchema, type State } from "../src/crawler.ts";
import { defaults, github } from "../src/github.ts";

const commit = "a".repeat(40);
const now = "2026-01-01T00:00:00.000Z";
const config = sourcesSchema.parse({
  schema_version: 1,
  seeds: ["Owner/Repo", "owner/repo"],
  community: [],
  lists: [],
  exclusions: ["owner/blocked"],
  categories: {},
});
const empty: State = { schema_version: 1, sources: [], nextDiscovery: 0 };

test("drops a repository that became private without retaining private metadata", async () => {
  const data = fixture();
  const found = await discover(
    config,
    structuredClone(empty),
    data.api(),
    data.limits,
    now,
    false,
  );
  const initial = await crawl(
    config,
    found.state,
    data.api(),
    data.limits,
    now,
    false,
  );
  const privateRepo = github(data.limits, {
    fetcher: async () =>
      Response.json({
        id: 123,
        full_name: "owner/private-rename",
        private: true,
        fork: false,
        archived: false,
        default_branch: "private-branch",
      }),
  });
  const changed = await crawl(
    config,
    initial.state,
    privateRepo,
    data.limits,
    now,
    false,
  );
  const [row] = changed.state.sources;
  assert.equal(privateRepo.requests, 1);
  assert.equal(row?.repository, "owner/repo");
  assert.equal(row?.status, "excluded");
  assert.deepEqual(row?.skills, []);
  assert.equal(row?.branch, undefined);
});

function fixture(extra = 0) {
  const requests: string[] = [];
  const packageFiles = [
    [
      "skills/frontend/SKILL.md",
      "---\nname: frontend\ndescription: React components\nlicense: MIT\n---\n",
    ],
    [
      "skills/frontend/nested/test-tools/SKILL.md",
      "---\nname: test-tools\ndescription: Playwright testing\n---\n",
    ],
    ["skills/frontend/references/readme.md", "details"],
    [
      "skills/invalid/SKILL.md",
      "---\nname: mismatch\ndescription: Invalid\n---\n",
    ],
  ] as const;
  const more = Array.from({ length: extra }, (_, i) => {
    const name = "extra-" + i;
    return [
      "skills/" + name + "/SKILL.md",
      "---\nname: " + name + "\ndescription: Fixture\n---\n",
    ] as const;
  });
  let status = 200;
  let removed = false;
  let revision = commit;
  const limits = { ...defaults, retries: 0, pageSize: 1, repositories: 2 };
  const fetcher: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    const path = url.pathname;
    requests.push(path + url.search);
    if (path === "/search/repositories")
      return Response.json({
        items: [
          {
            full_name:
              url.searchParams.get("page") === "1"
                ? "Owner/Repo"
                : "owner/blocked",
            private: false,
            archived: false,
            fork: false,
          },
        ],
      });
    if (path === "/repos/owner/repo") {
      if (new Headers(options?.headers).get("If-None-Match") === '"metadata"')
        return new Response(null, { status: 304 });
      return Response.json(
        {
          id: 123,
          full_name: "Owner/Repo",
          private: false,
          fork: false,
          archived: false,
          default_branch: "main",
          license: { spdx_id: "Apache-2.0" },
        },
        { headers: { ETag: '"metadata"' } },
      );
    }
    if (status !== 200) return new Response(null, { status });
    if (path === "/repos/owner/repo/git/ref/heads/main")
      return Response.json({ object: { type: "commit", sha: revision } });
    const archivePath = "/owner/repo/legacy.zip/" + revision;
    if (path === "/repos/owner/repo/zipball/" + revision)
      return Response.redirect(
        "https://codeload.github.com" + archivePath,
        302,
      );
    assert.equal(path, archivePath);
    assert.equal(new Headers(options?.headers).has("Authorization"), false);
    const files = Object.fromEntries(
      [...packageFiles, ...more].flatMap(([path, text], i) =>
        removed && i === 1
          ? []
          : [
              [
                "owner-repo-" + revision.slice(0, 7) + "/" + path,
                Buffer.from(text),
              ],
            ],
      ),
    );
    return new Response(new Uint8Array(zipSync(files)));
  };
  return {
    api: () => github(limits, { fetcher, token: "fixture-maintainer-token" }),
    limits,
    requests,
    fail: (code: number) => {
      status = code;
    },
    remove: () => {
      removed = true;
      revision = "b".repeat(40);
    },
  };
}

test("discovery normalizes, paginates, and excludes sources; crawl indexes only supported packages", async () => {
  const { api, limits, requests } = fixture();
  const found = await discover(
    config,
    structuredClone(empty),
    api(),
    limits,
    now,
    true,
  );
  assert.deepEqual(
    found.state.sources.map(({ repository }) => repository),
    ["owner/repo"],
  );
  assert.ok(requests.some((path) => path.endsWith("&page=2")));
  assert.deepEqual(found.state.sources[0]?.methods, [
    "seed",
    "topic",
    "repository-search",
  ]);
  const result = await crawl(config, found.state, api(), limits, now, false);
  const row = result.state.sources[0]!;
  assert.equal(row.status, "indexed");
  assert.equal(row.invalid, 1);
  assert.equal(row.skills.length, 2);
  const [frontend, nested] = row.skills;
  assert.equal(frontend!.fileCount, 2);
  assert.equal(frontend!.packageLicense, "MIT");
  assert.equal(frontend!.repositoryLicense, "Apache-2.0");
  assert.equal(frontend!.category, "Frontend");
  assert.equal(nested!.id, "github:123:skills/frontend/nested/test-tools");
  assert.equal(nested!.packageLicense, null);
  const built = snapshot(row.skills, now);
  assert.deepEqual(built, snapshot([...row.skills].reverse(), now));
  assert.deepEqual(
    validateSnapshot(built.manifest, Buffer.from(built.catalog)).statistics,
    { skills: 2, repositories: 1, categories: 2 },
  );
  assert.equal(built.manifest.catalogVersion, digest(built.catalog));
  assert.throws(
    () => snapshot([...row.skills, frontend!], now),
    /Duplicate catalog identity/,
  );
  assert.throws(
    () =>
      validateSnapshot(
        built.manifest,
        Buffer.from(built.catalog.replace("React", "Rtect")),
      ),
    /checksum/,
  );
  assert.equal(
    catalogSkillSchema.safeParse({
      ...frontend,
      source: { ...frontend!.source, repositoryUrl: "https://example.org" },
    }).success,
    false,
  );
});

test("unchanged commits skip snapshots, failures retain entries, and removal updates the catalog", async () => {
  const data = fixture();
  const found = await discover(
    config,
    structuredClone(empty),
    data.api(),
    data.limits,
    now,
    false,
  );
  const initial = await crawl(
    config,
    found.state,
    data.api(),
    data.limits,
    now,
    false,
  );
  data.requests.length = 0;
  const same = await crawl(
    config,
    initial.state,
    data.api(),
    data.limits,
    now,
    false,
  );
  assert.equal(same.state.sources[0]?.status, "unchanged");
  assert.equal(
    data.requests.some((path) => path.includes("/zipball/")),
    false,
  );
  data.fail(404);
  const failed = await crawl(
    config,
    same.state,
    data.api(),
    data.limits,
    now,
    false,
  );
  assert.equal(failed.state.sources[0]?.status, "unavailable");
  assert.deepEqual(
    failed.state.sources[0]?.skills,
    initial.state.sources[0]?.skills,
  );
  data.fail(200);
  data.remove();
  const next = await crawl(
    config,
    failed.state,
    data.api(),
    data.limits,
    now,
    true,
  );
  assert.deepEqual(
    next.state.sources[0]?.skills.map((entry) => entry.id),
    ["github:123:skills/frontend"],
  );
});

test("a single snapshot indexes each repository and checkpoints its completed revision", async () => {
  for (const extra of [0, 50]) {
    const data = fixture(extra);
    const api = data.api();
    const found = await discover(config, empty, api, data.limits, now, false);
    const saved: State[] = [];
    const result = await crawl(
      config,
      found.state,
      api,
      data.limits,
      now,
      false,
      async (state) => {
        saved.push(structuredClone(state));
      },
    );
    assert.equal(result.state.sources[0]?.skills.length, 2 + extra);
    assert.equal(saved.at(-1)?.sources[0]?.commit, commit);
    assert.equal(api.metrics.restRequests, 3);
    assert.equal(api.metrics.archiveDownloads, 1);
    assert.equal(api.metrics.gitOperations, 0);
    assert.ok(api.metrics.archiveBytes > 0);
    assert.equal(
      data.requests.some((path) => /git\/(?:trees|blobs)/.test(path)),
      false,
    );
  }
});

test("archive limits and internal REST budgets leave GitHub rate-limit counters untouched", async () => {
  const data = fixture();
  const limited = github(
    { ...data.limits, requests: 1 },
    {
      fetcher: async () => Response.json({ ok: true }),
    },
  );
  await limited.get("/repos/owner/repo", 128);
  await assert.rejects(
    limited.get("/repos/owner/other", 128),
    /REST request budget exhausted/,
  );
  assert.deepEqual(limited.metrics.rateLimits, { primary: 0, secondary: 0 });
  const bad = github(data.limits, {
    fetcher: async () =>
      Response.redirect(
        "https://codeload.github.com/owner/repo/legacy.zip/" +
          commit +
          "?token=private",
      ),
  });
  await assert.rejects(
    bad.repository("owner/repo").archive("owner/repo", commit),
    /redirect is unsupported/,
  );
  assert.equal(bad.metrics.archiveDownloads, 0);
});

test("manifest-only extraction still validates paths and accounts for supporting files", () => {
  const text = Buffer.from("archive fixture");
  const options = {
    skipExcluded: true,
    inflate: (path: string) => path.endsWith("/SKILL.md"),
  };
  const archive = zipSync({ "root/SKILL.md": text, "root/asset.txt": text });
  const zip = readSkillZip(archive, options);
  assert.equal(zip.files.get("root/asset.txt")?.size, text.byteLength);
  assert.deepEqual([...zip.contents.keys()], ["root/SKILL.md"]);
  assert.throws(
    () => readSkillZip(archive, { ...options, maxBytes: text.byteLength }),
    /after extraction/,
  );
  assert.throws(
    () =>
      readSkillZip(
        zipSync({ "root/SKILL.md": text, "root/../outside.txt": text }),
        options,
      ),
    /unsafe path/,
  );
  assert.throws(
    () =>
      readSkillZip(
        zipSync({
          "root/SKILL.md": text,
          "root/link": [text, { attrs: 0o120777 << 16 }],
        }),
        options,
      ),
    /unsupported file type/,
  );
});

test("GitHub backs off on rate limits, retries temporary responses and restricts redirects", async () => {
  let calls = 0;
  const limited = github(defaults, {
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 403,
        headers: { "retry-after": "60" },
      });
    },
  });
  await assert.rejects(limited.get("/repos/owner/repo", 128), /rate limit/);
  await assert.rejects(limited.get("/repos/owner/other", 128), /rate limit/);
  assert.equal(calls, 1);
  const retry = github(defaults, {
    fetcher: async () =>
      ++calls === 2
        ? new Response(null, { status: 503 })
        : Response.json({ fetched: true }),
  });
  assert.deepEqual(await retry.get("/repos/owner/repo", 128), {
    fetched: true,
  });
  const redirect = github(defaults, {
    fetcher: async () => Response.redirect("http://127.0.0.1/"),
  });
  await assert.rejects(
    redirect.get("/repos/owner/repo", 128),
    /Unsupported GitHub redirect/,
  );
});

test("the approved source set covers the reproducible baseline", async () => {
  const config = sourcesSchema.parse(
    JSON.parse(await readFile("sources/sources.json", "utf8")),
  );
  const raw = await readFile("sources/initial-catalog.json", "utf8");
  const baseline = catalogSchema.parse(JSON.parse(raw));
  assert.deepEqual(
    config.seeds,
    [...new Set(baseline.skills.map(({ source }) => source.repository))].sort(),
  );
  assert.deepEqual(snapshot(baseline.skills, now).manifest.statistics, {
    skills: 221,
    repositories: 9,
    categories: 13,
  });
  assert.equal(snapshot(baseline.skills, now).catalog, raw);
});

test("curated crawls verify the pinned catalog and fail closed on drift or partial results", async () => {
  const data = fixture();
  const { state } = await discover(
    config,
    empty,
    data.api(),
    data.limits,
    now,
    false,
  );
  const initial = await crawl(
    config,
    state,
    data.api(),
    data.limits,
    now,
    false,
  );
  const skills = initial.state.sources[0]!.skills;
  data.requests.length = 0;
  assert.deepEqual(
    await curatedCatalog(config, skills, data.api(), data.limits, now),
    skills,
  );
  assert.ok(data.requests.some((url) => url.endsWith("/zipball/" + commit)));
  assert.ok(
    !data.requests.some(
      (url) => url.includes("/heads/") || url.startsWith("/search/"),
    ),
  );
  await assert.rejects(
    curatedCatalog(config, skills.slice(1), data.api(), data.limits, now),
    /differs from baseline/,
  );
  data.fail(404);
  await assert.rejects(
    curatedCatalog(config, skills, data.api(), data.limits, now),
    /owner\/repo/,
  );
});
