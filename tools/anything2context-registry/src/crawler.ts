import { z } from "zod";
import {
  catalogId,
  catalogSkillSchema,
  gitCommit,
  isPrivateMarkdown,
  normalizeRepository,
  parseSkill,
  registryCategories,
  registryPackagePath,
  scanSecrets,
  type CatalogSkill,
} from "@anything2context/core";
import {
  decodeMarkdown,
  githubZipRoot,
  maxArchiveFileBytes,
  readSkillZip,
  skillZipPackages,
  ZipError,
} from "@anything2context/core/skill-zip";
import { DownloadError } from "@anything2context/core/github-zip";
import { digest } from "./catalog.ts";
import { CrawlBudgetError, GitHubError, type Limits } from "./github.ts";

const repositoryName = z
  .string()
  .transform(normalizeRepository)
  .pipe(z.string());
export const sourcesSchema = z.strictObject({
  schema_version: z.literal(1),
  seeds: z.array(repositoryName),
  community: z.array(repositoryName),
  lists: z.array(
    z.strictObject({
      attribution: z.url(),
      repositories: z.array(repositoryName),
    }),
  ),
  exclusions: z.array(repositoryName),
  categories: z.record(z.string(), z.enum(registryCategories)),
});
export type Sources = z.infer<typeof sourcesSchema>;
const method = z.enum([
  "seed",
  "community",
  "public-list",
  "topic",
  "repository-search",
]);
const repoSchema = z.object({
  id: z.number().int().positive(),
  full_name: repositoryName,
  private: z.boolean(),
  archived: z.boolean(),
  fork: z.boolean(),
  default_branch: z.string().min(1).max(255),
  stargazers_count: z.number().int().nonnegative().optional(),
  updated_at: z.iso.datetime().optional(),
  license: z.object({ spdx_id: z.string().nullable() }).nullish(),
});
const stateRow = z.strictObject({
  repository: repositoryName,
  methods: z.array(method),
  firstDiscovered: z.iso.datetime(),
  lastChecked: z.iso.datetime().optional(),
  lastSuccessful: z.iso.datetime().optional(),
  repositoryId: z.number().int().positive().optional(),
  branch: z.string().optional(),
  metadata: z
    .object({ etag: z.string().optional(), repository: repoSchema })
    .optional(),
  commit: z.string().regex(gitCommit).optional(),
  license: z.string().nullable().optional(),
  status: z.enum([
    "pending",
    "indexed",
    "unchanged",
    "failed",
    "rate limited",
    "unavailable",
    "excluded",
    "no supported skills",
  ]),
  failures: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  retryAt: z.number().optional(),
  diagnostic: z.string().optional(),
  skills: z.array(catalogSkillSchema),
});
export const stateSchema = z.strictObject({
  schema_version: z.literal(1),
  sources: z.array(stateRow),
  nextDiscovery: z.number().int().nonnegative(),
});
export type State = z.infer<typeof stateSchema>;
type Source = State["sources"][number];

const searchSchema = z.object({
  items: z.array(
    z.object({
      full_name: repositoryName,
      private: z.boolean(),
      archived: z.boolean(),
      fork: z.boolean(),
    }),
  ),
});
const revisionSchema = z.object({
  object: z.object({
    type: z.literal("commit"),
    sha: z.string().regex(gitCommit),
  }),
});
const queries = [
  "topic:agent-skills",
  "topic:agentskills",
  "topic:claude-skills",
  "topic:codex-skills",
  "agent skills in:name,description",
  '"SKILL.md" in:readme',
];
type GitHub = ReturnType<typeof import("./github.ts").github>;
type Repository = ReturnType<GitHub["repository"]>;

export async function discover(
  config: Sources,
  state: State,
  api: GitHub,
  limits: Limits,
  now: string,
  search: boolean,
) {
  const rows = new Map(state.sources.map((row) => [row.repository, row]));
  function add(repository: string, via: Source["methods"][number]) {
    const prior = rows.get(repository) ?? {
      repository,
      methods: [],
      firstDiscovered: now,
      skills: [],
      status: "pending",
      failures: 0,
      invalid: 0,
    };
    if (!prior.methods.includes(via)) prior.methods.push(via);
    rows.set(repository, prior);
  }
  for (const repository of config.seeds) add(repository, "seed");
  for (const repository of config.community) add(repository, "community");
  for (const { repositories } of config.lists)
    for (const repository of repositories) add(repository, "public-list");
  let nextDiscovery = state.nextDiscovery;
  const diagnostics: string[] = [];
  if (search) {
    for (let query = 0; query < queries.length; query++) {
      const index = nextDiscovery % queries.length;
      const q = queries[index]!;
      try {
        for (let page = 1; page <= limits.pages; page++) {
          const params = new URLSearchParams({
            q: q + " is:public fork:false archived:false",
            per_page: String(limits.pageSize),
            page: String(page),
          });
          const { items } = searchSchema.parse(
            await api.get("/search/repositories?" + params, 2 * 1024 * 1024),
          );
          for (const item of items) {
            if (
              !item.private &&
              !item.archived &&
              !item.fork &&
              !config.exclusions.includes(item.full_name)
            )
              add(item.full_name, index < 4 ? "topic" : "repository-search");
          }
          if (items.length < limits.pageSize) break;
        }
        nextDiscovery = (index + 1) % queries.length;
      } catch (error) {
        diagnostics.push(
          error instanceof GitHubError
            ? error.message
            : "Invalid GitHub discovery response.",
        );
        break;
      }
    }
  }
  return {
    state: { ...state, nextDiscovery, sources: [...rows.values()] },
    diagnostics,
  };
}

function metadata(value: unknown, max: number) {
  if (typeof value !== "string" || scanSecrets(value).length) return undefined;
  const result = value.replace(/\s+/gu, " ").trim();
  if (!result || /\p{C}/u.test(result)) return undefined;
  return Array.from(result).slice(0, max).join("").slice(0, max).trimEnd();
}

const keywords: [CatalogSkill["category"], RegExp][] = [
  ["Frontend", /\b(frontend|react|css|vue)\b/i],
  ["Design", /\b(design|figma|typography|branding)\b/i],
  ["Testing", /\b(test|testing|playwright|vitest)\b/i],
  ["Security", /\b(security|audit|permissions)\b/i],
  ["DevOps", /\b(deploy|docker|kubernetes|ci\/cd)\b/i],
  ["Database", /\b(database|sql|postgres|sqlite)\b/i],
  ["Data", /\b(data|analysis|spreadsheet|analytics)\b/i],
  ["Documentation", /\b(documentation|readme|technical writing)\b/i],
  ["Backend", /\b(backend|api|server)\b/i],
  ["Automation", /\b(automation|workflow)\b/i],
  ["Productivity", /\b(productivity|planning|organize)\b/i],
  ["Development", /\b(code|coding|development|debugging|programming)\b/i],
];
function classify(
  config: Sources,
  id: string,
  explicit: unknown,
  text: string,
) {
  const curated = Object.hasOwn(config.categories, id)
    ? config.categories[id]
    : undefined;
  if (curated) return { category: curated, categorySource: "curated" as const };
  const category = registryCategories.find(
    (value) =>
      typeof explicit === "string" &&
      value.toLowerCase() === explicit.toLowerCase(),
  );
  if (category) return { category, categorySource: "manifest" as const };
  return {
    category:
      keywords.find(([, pattern]) => pattern.test(text))?.[0] ?? "Other",
    categorySource: "registry" as const,
  };
}

function metadataLicense(repo: z.infer<typeof repoSchema>) {
  return (
    metadata(
      repo.license?.spdx_id === "NOASSERTION" ? null : repo.license?.spdx_id,
      256,
    ) ?? null
  );
}

async function extract(
  archive: Uint8Array,
  source: Source,
  repo: z.infer<typeof repoSchema>,
  commit: string,
  now: string,
  config: Sources,
  limits: Limits,
) {
  const zip = readSkillZip(archive, {
    skipExcluded: true,
    maxFiles: limits.files,
    maxFileBytes: maxArchiveFileBytes,
    maxBytes: limits.packageBytes,
    inflate: (path, size) =>
      path.endsWith("/SKILL.md") && size > 0 && size <= limits.manifestBytes,
  });
  const skills: CatalogSkill[] = [];
  let invalid = 0;
  if (!zip.files.size) return { skills, invalid };
  const wrapper = githubZipRoot(zip.files.keys());
  const previous = new Map(source.skills.map((entry) => [entry.id, entry]));
  for (const group of skillZipPackages(zip.files.keys(), [])) {
    const path = group.path.slice(wrapper.length + 1);
    const manifest = group.path + "/SKILL.md";
    const bytes = zip.contents.get(manifest);
    const size = group.files.reduce(
      (sum, file) => sum + zip.files.get(file)!.size,
      0,
    );
    if (
      !bytes ||
      path.split("/").length > limits.depth ||
      !registryPackagePath(path) ||
      group.files.some(
        (file) => !registryPackagePath(file.slice(wrapper.length + 1)),
      )
    ) {
      invalid++;
      continue;
    }
    try {
      const text = decodeMarkdown(bytes);
      const skill = parseSkill(text, manifest, "global");
      const description = metadata(skill.description, 1024);
      if (
        !description ||
        isPrivateMarkdown(text) ||
        scanSecrets(text).length ||
        (path && path.split("/").at(-1) !== skill.name)
      )
        throw new Error("Invalid package metadata.");
      const id = catalogId(repo.id, path);
      const tags = Array.isArray(skill.metadata.tags)
        ? [
            ...new Set(
              skill.metadata.tags
                .map((value) => metadata(value, 80))
                .filter((value): value is string => !!value),
            ),
          ]
            .sort()
            .slice(0, 20)
        : [];
      const entry = catalogSkillSchema.parse({
        id,
        name: skill.name,
        description,
        tags,
        displayName: metadata(skill.metadata["display-name"], 128),
        ...classify(
          config,
          id,
          skill.metadata.category,
          [skill.name, ...tags, description].join(" "),
        ),
        packageLicense: metadata(skill.metadata.license, 256) ?? null,
        repositoryLicense: metadataLicense(repo),
        fileCount: group.files.length,
        packageBytes: size,
        manifestDigest: digest(bytes),
        repositoryStars: repo.stargazers_count,
        repositoryUpdatedAt: repo.updated_at,
        indexedAt:
          previous.get(id)?.source.commit === commit
            ? previous.get(id)?.indexedAt
            : now,
        source: {
          provider: "github",
          repositoryId: repo.id,
          repository: repo.full_name,
          repositoryUrl: "https://github.com/" + repo.full_name,
          packagePath: path,
          manifestPath: manifest.slice(wrapper.length + 1),
          commit,
          archived: repo.archived,
        },
      });
      skills.push(entry);
    } catch {
      invalid++;
    }
  }
  return { skills, invalid };
}

export async function crawl(
  config: Sources,
  state: State,
  api: GitHub,
  limits: Limits,
  now: string,
  full: boolean,
  checkpoint?: (state: State) => Promise<void>,
  pins?: ReadonlyMap<string, string>,
) {
  const checked = Date.parse(now);
  const known = new Map(
    state.sources.flatMap((row) =>
      row.repositoryId === undefined ? [] : [[row.repositoryId, row] as const],
    ),
  );
  const claimed = new Map<number, Source[]>();
  const rows = new Map(state.sources.map((row) => [row.repository, row]));
  for (const row of rows.values()) {
    if (config.exclusions.includes(row.repository))
      rows.set(row.repository, { ...row, skills: [], status: "excluded" });
  }
  const eligible = [...rows.values()]
    .filter(
      (row) =>
        !config.exclusions.includes(row.repository) &&
        ((row.retryAt ?? 0) <= checked ||
          (full && row.status !== "rate limited")),
    )
    .sort(
      (a, b) =>
        (a.lastChecked ?? "").localeCompare(b.lastChecked ?? "") ||
        Number(b.methods.includes("seed")) -
          Number(a.methods.includes("seed")) ||
        a.repository.localeCompare(b.repository),
    )
    .slice(0, limits.repositories);
  let index = 0;
  const attempted: Source[] = [];
  let writing = Promise.resolve();
  function save(row: Source) {
    rows.set(row.repository, row);
    attempted.push(row);
    if (row.repositoryId !== undefined) known.set(row.repositoryId, row);
    if (!checkpoint) return;
    const snapshot = collect();
    writing = writing.then(() => checkpoint(snapshot));
    return writing;
  }
  async function worker() {
    while (index < eligible.length && api.canCrawl) {
      const row = eligible[index++]!;
      if (!rows.has(row.repository)) continue;
      const get: Repository = api.repository(row.repository);
      const base = "/repos/" + row.repository;
      let next: Source = { ...row, lastChecked: now, diagnostic: undefined };
      try {
        const metadata = await get.metadata(base, row.metadata?.etag);
        const repo = metadata
          ? repoSchema.parse(metadata.data)
          : row.metadata!.repository;
        if (repo.private) {
          // This inventory can be published. Keep only the submitted public reference.
          next = {
            ...next,
            branch: undefined,
            commit: undefined,
            metadata: undefined,
            license: undefined,
            skills: [],
            status: "excluded",
          };
          await save(next);
          continue;
        }
        if (pins && repo.full_name !== row.repository)
          throw new GitHubError("Pinned repository identity changed.", 422);
        const prior = known.get(repo.id) ?? row;
        const aliases = claimed.get(repo.id);
        if (aliases) {
          aliases.push(row);
          continue;
        }
        claimed.set(repo.id, [row]);
        next = {
          ...next,
          ...prior,
          repository: repo.full_name,
          repositoryId: repo.id,
          methods: [...new Set([...prior.methods, ...row.methods])].sort(),
          branch: repo.default_branch,
          metadata: {
            repository: repo,
            etag: metadata?.etag ?? (metadata ? undefined : row.metadata?.etag),
          },
          license: repo.license?.spdx_id ?? null,
          lastChecked: now,
          diagnostic: undefined,
        };
        if (
          config.exclusions.includes(repo.full_name) ||
          config.exclusions.includes(prior.repository) ||
          ((repo.archived || repo.fork) &&
            !next.methods.some(
              (via) =>
                via === "seed" || via === "community" || via === "public-list",
            ))
        ) {
          next = { ...next, skills: [], commit: undefined, status: "excluded" };
        } else {
          const canonical = "/repos/" + repo.full_name;
          const ref = repo.default_branch
            .split("/")
            .map(encodeURIComponent)
            .join("/");
          const sha =
            pins?.get(row.repository) ??
            revisionSchema.parse(
              await get.revision(canonical + "/git/ref/heads/" + ref),
            ).object.sha;
          const unchanged = !full && sha === next.commit;
          if (unchanged) {
            next.skills = next.skills.map((entry) => ({
              ...entry,
              repositoryStars: repo.stargazers_count,
              repositoryUpdatedAt: repo.updated_at,
              repositoryLicense: metadataLicense(repo),
              source: {
                ...entry.source,
                repository: repo.full_name,
                repositoryUrl: "https://github.com/" + repo.full_name,
                archived: repo.archived,
              },
            }));
          } else {
            const archive = await get.archive(repo.full_name, sha);
            Object.assign(
              next,
              await extract(archive, next, repo, sha, now, config, limits),
            );
          }
          next = {
            ...next,
            commit: sha,
            lastSuccessful: now,
            retryAt: undefined,
            failures: 0,
            status: unchanged
              ? "unchanged"
              : next.skills.length
                ? "indexed"
                : "no supported skills",
          };
        }
      } catch (error) {
        const status = error instanceof GitHubError ? error.status : undefined;
        next = {
          ...next,
          failures: next.failures + 1,
          retryAt:
            error instanceof CrawlBudgetError
              ? undefined
              : error instanceof GitHubError && error.retryAt !== undefined
                ? error.retryAt
                : checked +
                  Math.min(24, 2 ** Math.min(5, next.failures)) * 3_600_000,
          status:
            status === 429
              ? "rate limited"
              : status === 404
                ? "unavailable"
                : "failed",
          diagnostic:
            error instanceof GitHubError
              ? error.message
              : error instanceof ZipError
                ? error.status === 413
                  ? "Repository ZIP exceeds extraction limits."
                  : "Repository ZIP contains unsafe or invalid entries."
                : error instanceof DownloadError
                  ? error.message
                  : "Invalid response or connection failure.",
        };
      }
      if (next.repositoryId !== undefined) {
        const previous = known.get(next.repositoryId);
        if (previous && previous.repository !== next.repository)
          rows.delete(previous.repository);
      }
      if (next.repository !== row.repository) rows.delete(row.repository);
      await save(next);
    }
  }
  // A redirect and its canonical name can be crawled by different workers.
  function collect(): State {
    const aliases = new Set<string>();
    for (const [id, claims] of claimed) {
      const canonical = known.get(id)?.repository;
      if (canonical)
        for (const claim of claims)
          if (claim.repository !== canonical) aliases.add(claim.repository);
    }
    const sources = [...rows.values()]
      .filter(
        (row) =>
          !aliases.has(row.repository) &&
          (row.repositoryId === undefined ||
            known.get(row.repositoryId)?.repository === row.repository),
      )
      .map((row) => {
        const aliases =
          row.repositoryId === undefined
            ? []
            : (claimed.get(row.repositoryId) ?? []);
        return {
          ...row,
          firstDiscovered: [
            row.firstDiscovered,
            ...aliases.map((alias) => alias.firstDiscovered),
          ].sort()[0]!,
          methods: [
            ...new Set([
              ...row.methods,
              ...aliases.flatMap((alias) => alias.methods),
            ]),
          ].sort(),
        };
      })
      .sort((a, b) => a.repository.localeCompare(b.repository));
    return { ...state, sources };
  }
  await Promise.all(Array.from({ length: limits.concurrency }, worker));
  return { state: collect(), attempted };
}
