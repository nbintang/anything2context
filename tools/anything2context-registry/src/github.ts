import { setTimeout as delay } from "node:timers/promises";
import {
  boundedResponseBytes,
  githubCommitZip,
} from "@anything2context/core/github-zip";
import {
  maxArchiveBytes,
  maxArchiveDownloadBytes,
  maxArchiveFiles,
} from "@anything2context/core/skill-zip";

const api = new URL("https://api.github.com/");
export const defaults = {
  concurrency: 1,
  perRepository: 8,
  depth: 16,
  manifestBytes: 512 * 1024,
  files: maxArchiveFiles,
  packageBytes: maxArchiveBytes,
  durationMs: 120_000,
  retries: 2,
  requests: 55,
  archives: 16,
  archiveBytes: maxArchiveDownloadBytes,
  bytes: 256 * 1024 * 1024,
  repositories: 60,
  pages: 2,
  pageSize: 25,
};
export type Limits = typeof defaults;

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAt?: number,
  ) {
    super(message);
  }
}

export class CrawlBudgetError extends GitHubError {
  constructor(message: string) {
    super(message, 503);
  }
}

type Operation =
  "search" | "metadata" | "revision" | "archiveTicket" | "archiveDownload";
type Counters = {
  operations: Partial<Record<Operation, number>>;
  bytes: number;
};
const counters = (): Counters => ({ operations: {}, bytes: 0 });

function retryTime(retry: string | null, reset: number) {
  if (retry !== null) {
    const seconds = Number(retry);
    return Number.isFinite(seconds)
      ? Date.now() + seconds * 1000
      : Date.parse(retry);
  }
  return reset;
}

export function github(
  limits: Limits,
  options: { token?: string; fetcher?: typeof fetch } = {},
) {
  const start = Date.now();
  const deadline = start + limits.durationMs;
  const fetcher = options.fetcher ?? fetch;
  const blocked = new Map<string, number>();
  const totals = counters();
  const byRepository = new Map<string, Counters>();
  const rateLimits = { primary: 0, secondary: 0 };
  let rest = 0;
  let archives = 0;
  let archiveBytes = 0;

  async function body(
    response: Response,
    limit: number,
    count: Counters,
    archive = false,
  ) {
    const room = limits.bytes - totals.bytes;
    return boundedResponseBytes(
      response,
      Math.min(limit, room),
      "GitHub response exceeds download limits.",
      (bytes) => {
        totals.bytes += bytes;
        if (count !== totals) count.bytes += bytes;
        if (archive) archiveBytes += bytes;
        if (totals.bytes > limits.bytes)
          throw new CrawlBudgetError("Run download byte budget exhausted.");
      },
    );
  }

  async function request(
    input: string,
    operation: Operation,
    count: Counters,
    consume?: () => void,
    etag?: string,
  ): Promise<Response> {
    let url = new URL(input, api);
    const archive = operation === "archiveDownload";
    const facility = archive
      ? "archive"
      : operation === "search"
        ? "search"
        : "core";
    for (let attempt = 0, redirects = 0; ;) {
      if (
        url.username ||
        url.password ||
        (archive
          ? url.origin !== "https://codeload.github.com"
          : url.origin !== api.origin ||
            !/^\/(?:search\/repositories$|repos\/|repositories\/)/.test(
              url.pathname,
            ))
      )
        throw new GitHubError("Unsupported GitHub redirect.", 422);
      const blockedUntil = Math.max(
        blocked.get(facility) ?? 0,
        blocked.get("secondary") ?? 0,
      );
      if (blockedUntil > Date.now())
        throw new GitHubError("GitHub rate limit reached.", 429, blockedUntil);
      const time = deadline - Date.now();
      if (time <= 0)
        throw new CrawlBudgetError("Run duration budget exhausted.");
      if (totals.bytes >= limits.bytes)
        throw new CrawlBudgetError("Run download byte budget exhausted.");
      if (archive) {
        if (archives >= limits.archives)
          throw new CrawlBudgetError("Archive download budget exhausted.");
        archives++;
      } else {
        if (rest >= limits.requests)
          throw new CrawlBudgetError("REST request budget exhausted.");
        consume?.();
        rest++;
      }
      totals.operations[operation] = (totals.operations[operation] ?? 0) + 1;
      if (count !== totals)
        count.operations[operation] = (count.operations[operation] ?? 0) + 1;
      try {
        const response = await fetcher(url, {
          redirect: "manual",
          credentials: "omit",
          signal: AbortSignal.timeout(
            Math.min(time, archive ? 60_000 : 15_000),
          ),
          headers: {
            "User-Agent": "Anything2ContextRegistry",
            ...(!archive && { Accept: "application/vnd.github+json" }),
            ...(!archive &&
              options.token && { Authorization: "Bearer " + options.token }),
            ...(etag && { "If-None-Match": etag }),
          },
        });
        const retry = response.headers.get("retry-after");
        const reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
        const exhausted = response.headers.get("x-ratelimit-remaining") === "0";
        if (exhausted)
          blocked.set(
            facility,
            Math.max(Date.now() + 1000, reset || Date.now() + 60_000),
          );
        if (
          response.ok ||
          (response.status === 304 && etag) ||
          (response.status === 302 && operation === "archiveTicket")
        )
          return response;

        const location = response.headers.get("location");
        if (
          !archive &&
          [301, 302, 307, 308].includes(response.status) &&
          location &&
          redirects++ < 2
        ) {
          await response.body?.cancel();
          url = new URL(location, url);
          continue;
        }
        let limited =
          response.status === 429 ||
          (response.status === 403 && (exhausted || retry !== null));
        if (!limited && response.status === 403 && response.body) {
          const details = await body(response, 8192, count, archive).catch(
            () => undefined,
          );
          limited =
            !!details &&
            /secondary rate limit/i.test(new TextDecoder().decode(details));
        } else {
          await response.body?.cancel();
        }
        if (limited) {
          const type = exhausted ? "primary" : "secondary";
          const until = Math.max(
            Date.now() + 1000,
            retryTime(retry, exhausted ? reset : 0) || Date.now() + 60_000,
          );
          rateLimits[type]++;
          blocked.set(exhausted ? facility : "secondary", until);
          throw new GitHubError(
            "GitHub " + type + " rate limit reached.",
            429,
            until,
          );
        }
        throw new GitHubError(
          "GitHub HTTP " + response.status,
          response.status,
        );
      } catch (error) {
        const wait = 250 * 2 ** attempt + Math.random() * 200;
        if (
          error instanceof CrawlBudgetError ||
          (error instanceof GitHubError && error.status < 500) ||
          attempt++ >= limits.retries ||
          Date.now() + wait >= deadline
        )
          throw error;
        await delay(wait);
      }
    }
  }

  async function decode(
    response: Response,
    max: number,
    count: Counters,
  ): Promise<unknown> {
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await body(response, max, count),
      ),
    );
  }

  return {
    async get(path: string, max: number) {
      const operation = path.startsWith("/search/") ? "search" : "metadata";
      return decode(await request(path, operation, totals), max, totals);
    },
    get requests() {
      return rest;
    },
    get canCrawl() {
      return (
        Date.now() < deadline &&
        rest < limits.requests &&
        totals.bytes < limits.bytes &&
        Math.max(blocked.get("core") ?? 0, blocked.get("secondary") ?? 0) <=
          Date.now()
      );
    },
    get metrics() {
      return {
        restRequests: rest,
        archiveDownloads: archives,
        gitOperations: 0,
        downloadedBytes: totals.bytes,
        archiveBytes,
        operations: totals.operations,
        byRepository: Object.fromEntries(byRepository),
        rateLimits,
        durationMs: Date.now() - start,
        peakRssBytes: process.resourceUsage().maxRSS * 1024,
      };
    },
    repository(repository: string) {
      const count = byRepository.get(repository) ?? counters();
      byRepository.set(repository, count);
      let remaining = limits.perRepository;
      function consume() {
        if (remaining <= 0)
          throw new CrawlBudgetError(
            "Repository REST request budget exhausted.",
          );
        remaining--;
      }
      return {
        async metadata(path: string, etag?: string) {
          const response = await request(
            path,
            "metadata",
            count,
            consume,
            etag,
          );
          if (response.status === 304) return undefined;
          return {
            data: await decode(response, 256 * 1024, count),
            etag: response.headers.get("etag") ?? undefined,
          };
        },
        async revision(path: string) {
          return decode(
            await request(path, "revision", count, consume),
            32 * 1024,
            count,
          );
        },
        async archive(repository: string, sha: string) {
          if (archives >= limits.archives)
            throw new CrawlBudgetError("Archive download budget exhausted.");
          const response = await githubCommitZip(repository, sha, (url, type) =>
            request(
              url,
              type === "ticket" ? "archiveTicket" : "archiveDownload",
              count,
              consume,
            ),
          );
          return body(
            response,
            Math.min(limits.archiveBytes, maxArchiveDownloadBytes),
            count,
            true,
          );
        },
      };
    },
  };
}
