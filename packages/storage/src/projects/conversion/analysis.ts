import { ContextStoreError } from "@/filesystem/errors";
import { readApplicationFile } from "@/filesystem/application-file";
import { writeFileAtomic, readBoundedFile } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { projectContextHome } from "@/workspace/context-home";
import { readProjectRegistry, projectRoot } from "@/projects/registry/store";
import {
  legacyPrivateMarkdown,
  instructionForAgent,
  parseConfiguration,
} from "@anything2context/core";
import {
  estimateContextTokens,
  projectContextLimits as limits,
  safeProjectText,
} from "@anything2context/core/project-context";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import {
  digest,
  inventoryRepository,
  manifestFacts,
  readRepositoryText,
  rootIdentity,
  type Candidate,
} from "@/projects/conversion/repository";

export const workflowVersion = 1;
const snapshotVersion = 1;
const compact = z.object({
  name: z.string().optional(),
  dependencies: z.array(z.string()).optional(),
  scripts: z.array(z.string()).optional(),
  declarations: z.array(z.string()).optional(),
});
const row = z.object({
  stamp: z.string(),
  fingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  facts: compact.optional(),
});
const snapshot = z.object({
  schema_version: z.literal(snapshotVersion),
  workflow: z.literal(workflowVersion),
  identity: z.string(),
  policy: z.string(),
  complete: z.boolean(),
  files: z.record(z.string(), row),
});
type Snapshot = z.infer<typeof snapshot>;
type Row = z.infer<typeof row>;
type Evidence = {
  id: string;
  path: string;
  kind: Candidate["kind"];
  fingerprint?: string;
  excerpt?: string;
  lines?: [number, number];
  facts?: Row["facts"];
  clipped?: boolean;
};

const fail = (message: string) => new ContextStoreError(412, message);
const estimate = (data: unknown) => estimateContextTokens(JSON.stringify(data));
const view = (file: Candidate) => ({ path: file.path, kind: file.kind });
const evidenceId = (path: string, fingerprint: string, window: number) =>
  digest(JSON.stringify([path, fingerprint, window])).slice(0, 24);
const cachePath = (home: string, root: string) =>
  join(home, "private", "project-analysis", digest(root) + ".json");
const key = (path: string) =>
  process.platform === "win32" ? path.toLowerCase() : path;

async function scan(
  home: string,
  root: string,
  budget: { bytes: number; reads: number },
  signal?: AbortSignal,
) {
  const identity = await rootIdentity(root);
  if (key(await projectRoot(home, root)) !== key(root))
    throw fail("Project moved.");
  const registry = (await readProjectRegistry(home)).projects;
  const nested = new Set(
    registry
      .map(({ path }) => relative(root, path))
      .filter(
        (path) =>
          path &&
          !isAbsolute(path) &&
          path !== ".." &&
          !path.startsWith(".." + sep),
      )
      .map((path) => key(path.split(sep).join("/"))),
  );
  const homePath = relative(root, home);
  if (
    homePath &&
    !isAbsolute(homePath) &&
    homePath !== ".." &&
    !homePath.startsWith(".." + sep)
  )
    nested.add(key(homePath.split(sep).join("/")));
  const result = await inventoryRepository(root, nested, budget, signal);
  if (identity !== (await rootIdentity(root))) throw fail("Project moved.");
  const record = registry.find(({ path }) => key(path) === key(root));
  const initialized = await exists(
    await safePath(root, projectContextHome(root)),
  );
  const configuration = await Promise.all(
    [projectContextHome(root), home].map(async (folder) => {
      const file = await readApplicationFile(
        folder,
        join(folder, "config.toml"),
        512 * 1024,
      );
      return parseConfiguration(file.source, file.format);
    }),
  );
  const policy = digest(
    JSON.stringify([result.ignoreDigest, [...nested].sort(), configuration]),
  );
  const inventory = digest(JSON.stringify([policy, result.gaps, result.files]));
  return { ...result, identity, record, initialized, policy, inventory };
}

async function loadSnapshot(
  home: string,
  root: string,
  identity: string,
  policy: string,
) {
  try {
    const path = await safePath(home, cachePath(home, root));
    const bytes = await readBoundedFile(path, 6 * 1024 * 1024, {
      tooLarge: "Cache too large",
      changed: "Cache changed",
    });
    const cached = snapshot.parse(JSON.parse(bytes.toString("utf8")));
    if (cached.identity === identity && cached.policy === policy) return cached;
  } catch {
    // A cache miss never prevents analysis.
  }
}

export async function startProjectAnalysis(
  home: string,
  root: string,
  signal?: AbortSignal,
) {
  const budget = { bytes: 0, reads: 0 };
  const state = await scan(home, root, budget, signal);
  const previous = await loadSnapshot(home, root, state.identity, state.policy);
  const files = new Map(state.files.map((file) => [file.path, file]));
  const rows = new Map<string, Row>();
  const added = [];
  const modified = [];
  const removed = new Set(previous ? Object.keys(previous.files) : []);
  const renamed: { from: string; to: string }[] = [];
  const touched = new Set<string>();
  const delivered = new Map<string, Evidence>();
  const counted = new Set<string>();
  const excerpts = new Map<
    string,
    Awaited<ReturnType<typeof readRepositoryText>>
  >();
  const gaps = new Set(state.gaps);
  let cacheHits = 0;
  let consumed = 0;
  let lastActivity = Date.now();
  const id = randomUUID();
  for (const file of state.files) {
    const before =
      previous && Object.hasOwn(previous.files, file.path)
        ? previous.files[file.path]
        : undefined;
    if (before?.stamp === file.stamp) {
      rows.set(file.path, before);
      cacheHits++;
    } else {
      rows.set(file.path, { stamp: file.stamp });
      if (before) {
        modified.push(file.path);
        touched.add(file.path);
      } else {
        added.push(file.path);
        touched.add(file.path);
      }
    }
    removed.delete(file.path);
  }
  for (const path of removed) touched.add(path);
  const completeInventory = ![...gaps].some(
    (gap) => gap !== "restricted_or_oversized_files",
  );
  // Confirm a bounded set of changed files. Other changes still invalidate dependent documents.
  async function read(file: Candidate) {
    if (excerpts.has(file.path)) return excerpts.get(file.path);
    const data = await readRepositoryText(
      root,
      file.path,
      budget,
      file.kind === "instruction",
    );
    if (!data) {
      gaps.add("restricted_unavailable_or_read_limit");
      return;
    }
    if (file.kind === "documentation" || file.kind === "instruction") {
      try {
        if (legacyPrivateMarkdown(data.text)) {
          gaps.add("private_evidence");
          return;
        }
      } catch {
        gaps.add("invalid_evidence_metadata");
        return;
      }
    }
    if (file.stamp !== data.stamp)
      throw fail("Evidence changed during analysis.");
    const current = rows.get(file.path)!;
    current.fingerprint = data.fingerprint;
    if (file.kind === "manifest")
      current.facts = manifestFacts(file.path, data.text);
    excerpts.set(file.path, data);
    return data;
  }
  for (const file of state.files
    .filter((file) => file.kind === "manifest")
    .slice(0, 16)) {
    const cached = rows.get(file.path)?.facts;
    if (!cached || !safeProjectText(JSON.stringify(cached))) {
      rows.set(file.path, { stamp: file.stamp });
      await read(file);
    }
  }
  if (previous && completeInventory && previous.complete && removed.size) {
    const removedByDigest = new Map<string, string[]>();
    for (const path of removed) {
      const hash = previous.files[path]?.fingerprint;
      if (hash)
        removedByDigest.set(hash, [...(removedByDigest.get(hash) ?? []), path]);
    }
    if (removedByDigest.size) {
      const addedByDigest = new Map<string, string[]>();
      // Only claim a rename when the available inventory and hashes support a unique match.
      const newPaths = added.length <= 24 ? added : [];
      for (const path of newPaths) {
        const hash =
          rows.get(path)?.fingerprint ??
          (await read(files.get(path)!))?.fingerprint;
        if (hash)
          addedByDigest.set(hash, [...(addedByDigest.get(hash) ?? []), path]);
      }
      for (const [hash, paths] of addedByDigest) {
        const old = removedByDigest.get(hash);
        if (paths.length === 1 && old?.length === 1) {
          renamed.push({ from: old[0]!, to: paths[0]! });
          removed.delete(old[0]!);
        }
      }
    }
  }

  function ensureActive() {
    if (Date.now() - lastActivity >= limits.idleMs)
      throw fail("Analysis expired. Start a fresh analysis.");
    lastActivity = Date.now();
  }

  function disclose(
    payload: Record<string, unknown>,
    candidates: Evidence[],
    limit: number,
  ) {
    const evidence: Evidence[] = [];
    // Reserve space for counters and for the truncation indicator.
    const remaining = Math.min(limit, limits.sessionTokens - consumed);
    const wrap = (truncated: boolean, tokens: number, remaining: number) => ({
      ...payload,
      evidence,
      estimatedTokens: tokens,
      remainingEstimatedTokens: remaining,
      truncated,
    });
    if (estimate(wrap(true, 99999, 99999)) > remaining)
      return {
        analysisId: id,
        status: "budget_exhausted",
        remainingEstimatedTokens: limits.sessionTokens - consumed,
      };
    let truncated = false;
    for (const candidate of candidates) {
      if (counted.has(candidate.id)) continue;
      evidence.push(candidate);
      const next = wrap(true, 99999, 99999);
      if (
        estimate(next) > remaining ||
        Buffer.byteLength(JSON.stringify(next)) > limits.responseBytes
      ) {
        evidence.pop();
        truncated = true;
        continue;
      }
      counted.add(candidate.id);
      if (candidate.fingerprint) delivered.set(candidate.id, candidate);
    }
    const tokens = estimate(wrap(truncated, 99999, 99999));
    consumed += tokens;
    return wrap(truncated, tokens, limits.sessionTokens - consumed);
  }

  const listed = new Set<string>();
  const descriptors = new Map(
    state.files.map((file) => [digest(file.path).slice(0, 24), file]),
  );
  function catalog(topic = "", module = "", limit = 18) {
    const terms = topic.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const match = (path: string) =>
      terms.filter((term) => path.toLowerCase().includes(term)).length;
    return [...descriptors]
      .filter(
        ([id, file]) =>
          !listed.has(id) &&
          (!module ||
            file.path.startsWith(module + "/") ||
            file.path === module),
      )
      .sort(
        ([, a], [, b]) =>
          match(b.path) - match(a.path) || a.priority - b.priority,
      )
      .slice(0, limit)
      .map(([id, file]) => ({ id, ...view(file) }));
  }
  const eligiblePaths = new Set(state.files.map((f) => f.path));
  function noteCatalog(items: ReturnType<typeof catalog>) {
    for (const item of items) listed.add(item.id);
    return items;
  }
  return {
    id,
    root,
    state,
    delivered,
    touched,
    eligiblePaths,
    ensureActive,
    overview(skill: string, context: unknown) {
      const manifests: Evidence[] = state.files.flatMap((file) => {
        const entry = rows.get(file.path);
        return entry?.facts && entry.fingerprint
          ? [
              {
                id: evidenceId(file.path, entry.fingerprint, -1),
                ...view(file),
                fingerprint: entry.fingerprint,
                facts: entry.facts,
              },
            ]
          : [];
      });
      const technologies = [
        ...new Set(
          state.files.flatMap((file) =>
            file.technology ? [file.technology] : [],
          ),
        ),
      ];
      return disclose(
        {
          analysisId: id,
          skill,
          registered: !!state.record,
          projectId: state.record?.id,
          initialized: state.initialized,
          technologies,
          directories: state.directories.slice(0, 6),
          changes: previous && {
            added: added.length - renamed.length,
            modified: modified.length,
            removed: completeInventory ? removed.size : undefined,
            renamed: renamed.length,
            paths: [...touched].slice(0, 6),
          },
          coverage: {
            entries: state.visited,
            candidates: files.size,
            gaps: [...gaps],
          },
          context,
          candidates: noteCatalog(catalog("", "", 6)),
        },
        manifests,
        limits.overviewTokens,
      );
    },
    structure(topic: string, module: string) {
      ensureActive();
      if (limits.sessionTokens - consumed < 350)
        return disclose({ analysisId: id }, [], 0);
      const candidates = catalog(topic, module, 8);
      const result = disclose(
        {
          analysisId: id,
          candidates,
          moreCandidates: descriptors.size > listed.size + candidates.length,
          gaps: [...gaps],
        },
        [],
        limits.evidenceTokens,
      );
      if ("evidence" in result) noteCatalog(candidates);
      return result;
    },
    async evidence(
      requests: { id: string; topic?: string; line?: number }[],
      signal?: AbortSignal,
    ) {
      ensureActive();
      if (limits.sessionTokens - consumed < 350)
        return disclose({ analysisId: id }, [], 0);
      const evidence: Evidence[] = [];
      const omitted = new Set<string>();
      for (const request of requests) {
        signal?.throwIfAborted();
        const file = descriptors.get(request.id);
        if (!file || !listed.has(request.id))
          throw new ContextStoreError(
            400,
            "Select a candidate returned by this analysis.",
          );
        const result = await read(file);
        if (!result) {
          omitted.add("unavailable_or_restricted");
          continue;
        }
        const lines = (
          file.kind === "instruction"
            ? instructionForAgent(result.text)
            : result.text
        ).split(/\r?\n/);
        const index =
          request.line === undefined
            ? Math.max(
                0,
                lines.findIndex(
                  (line) =>
                    request.topic &&
                    line.toLowerCase().includes(request.topic.toLowerCase()),
                ),
              )
            : request.line - 1;
        if (index >= lines.length) {
          omitted.add("line_out_of_range");
          continue;
        }
        const start = Math.floor(index / 12) * 12;
        const id = evidenceId(file.path, result.fingerprint, start);
        if (counted.has(id) || evidence.some((item) => item.id === id)) {
          omitted.add("already_delivered");
          continue;
        }
        const window = lines.slice(start, start + 12).join("\n");
        const excerpt = window.slice(0, 1400);
        evidence.push({
          id,
          ...view(file),
          fingerprint: result.fingerprint,
          excerpt,
          clipped: excerpt.length < window.length,
          lines: [start + 1, start + excerpt.split("\n").length],
        });
      }
      return disclose(
        { analysisId: id, omitted: [...omitted], gaps: [...gaps] },
        evidence,
        limits.evidenceTokens,
      );
    },
    async check(
      sources: readonly { path: string; digest: string }[],
      signal?: AbortSignal,
      inventory = true,
    ) {
      const freshBudget = { bytes: 0, reads: 0 };
      if ((await rootIdentity(root)) !== state.identity)
        throw fail("Project moved. Start a fresh analysis.");
      if (
        inventory &&
        (await scan(home, root, freshBudget, signal)).inventory !==
          state.inventory
      )
        throw fail("Repository inventory changed. Start a fresh analysis.");
      for (const source of sources) {
        signal?.throwIfAborted();
        const data = await readRepositoryText(
          root,
          source.path,
          freshBudget,
          true,
        );
        if (!data || data.fingerprint !== source.digest)
          throw fail("Cited evidence changed. Start a fresh analysis.");
      }
    },
    async cache() {
      const value: Snapshot = {
        schema_version: snapshotVersion,
        workflow: workflowVersion,
        identity: state.identity,
        policy: state.policy,
        complete: completeInventory,
        files: Object.fromEntries(rows),
      };
      const path = await safePath(home, cachePath(home, root));
      const text = JSON.stringify(value);
      if (Buffer.byteLength(text) <= 6 * 1024 * 1024)
        await writeFileAtomic(path, text, 0o600);
    },
    metrics: () => ({
      ...budget,
      cacheHits,
      visited: state.visited,
      estimatedTokens: consumed,
    }),
  };
}

export type ProjectAnalysis = Awaited<ReturnType<typeof startProjectAnalysis>>;
