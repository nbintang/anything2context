import { gitCommit, githubRepository } from "@/skills/registry/repository";
import { isUnsafeArchiveSegment } from "@/skills/archive/path-policy";

export class DownloadError extends Error {
  constructor(
    readonly status: 413 | 422,
    message: string,
  ) {
    super(message);
  }
}

export async function boundedResponseBytes(
  response: Response,
  limit: number,
  message: string,
  received?: (bytes: number) => void,
) {
  if (
    !response.body ||
    Number(response.headers.get("content-length")) > limit
  ) {
    await response.body?.cancel();
    throw new DownloadError(413, message);
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      received?.(value.byteLength);
      if (bytes > limit) throw new DownloadError(413, message);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const data = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

export async function githubCommitZip(
  repository: string,
  commit: string,
  get: (url: string, type: "ticket" | "archive") => Promise<Response>,
) {
  if (
    !githubRepository.test(repository) ||
    repository.split("/").some(isUnsafeArchiveSegment) ||
    !gitCommit.test(commit.toLowerCase())
  )
    throw new DownloadError(422, "Invalid pinned GitHub repository reference.");
  const response = await get(
    "https://api.github.com/repos/" + repository + "/zipball/" + commit,
    "ticket",
  );
  if (response.status !== 302) return response;
  const location = response.headers.get("location");
  await response.body?.cancel();
  if (!location)
    throw new DownloadError(422, "GitHub archive redirect is missing.");
  const url = URL.canParse(location) ? new URL(location) : undefined;
  const path = url?.pathname.toLowerCase().split("/");
  const [owner, repo] = repository.toLowerCase().split("/");
  if (
    !url ||
    url.origin !== "https://codeload.github.com" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    path?.length !== 5 ||
    path[1] !== owner ||
    path[2] !== repo ||
    !["legacy.zip", "zip"].includes(path[3]!) ||
    path[4] !== commit.toLowerCase()
  )
    throw new DownloadError(422, "GitHub archive redirect is unsupported.");
  return get(url.href, "archive");
}
