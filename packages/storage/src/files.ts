import { boundedResponseBytes, DownloadError } from "@anything2context/core/github-zip";
import { rememberZipPath, ZipError } from "@anything2context/core/skill-zip";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, realpath, rename, rm, utimes, writeFile } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
  sep,
} from "node:path";

export { isExcludedArchiveSegment, isUnsafeArchiveSegment } from "@anything2context/core";

/** Direktori yang tidak pernah diperiksa saat mencari file konteks. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", ".git"]);

export function isMarkdownDiscoveryDirectory(name: string) {
  return (!name.startsWith(".") || name === ".a2c" || name === ".contextant") &&
    !SKIPPED_DIRS.has(name);
}

export async function findMarkdownFiles(
  root: string,
  extension = /\.md$/,
): Promise<string[]> {
  const files: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (
        dir === root &&
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!isMarkdownDiscoveryDirectory(entry.name)) continue;
        await walk(full);
      } else if (entry.isFile() && extension.test(entry.name)) {
        files.push(full);
      }
    }
  }

  await walk(root);
  return files.sort();
}

/**
 * Tulis file secara atomik: tulis ke file sementara di direktori yang sama,
 * lalu rename. Parent directory dibuat bila belum ada.
 */
export async function writeFileAtomic(
  path: string,
  content: string | Uint8Array,
  mode?: number,
  beforeReplace?: () => Promise<void>,
  modifiedAt?: number,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${randomUUID()}`;
  try {
    await writeFile(tmp, content, { encoding: "utf8", flag: "wx", mode });
    if (modifiedAt !== undefined) {
      const modified = new Date(modifiedAt);
      await utimes(tmp, modified, modified);
    }
    await beforeReplace?.();
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export class ContextStoreError extends Error {
  constructor(
    readonly status: 400 | 404 | 412 | 413 | 422,
    message: string,
  ) {
    super(message);
  }
}

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && e.code === "ENOENT")
      return false;
    throw e;
  }
}
/** Reject links in every existing component before any file access. */
export async function safePath(root: string, target = root): Promise<string> {
  const base = resolve(root),
    path = resolve(target),
    rel = relative(base, path);
  if (
    isAbsolute(rel) ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    resolve(base, rel) !== path
  )
    throw new Error("Path outside authorized directory");
  let current = parse(path).root;
  for (const part of path.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    if ((await exists(current)) && (await lstat(current)).isSymbolicLink())
      throw new Error(`Symbolic links are not allowed: ${current}`);
  }
  return path;
}

/** Resolve Windows aliases after checking each component for links. */
export async function canonicalLocalPath(path: string): Promise<string> {
  const selected = await safePath(path);
  if (process.platform !== "win32") return selected;

  const tail: string[] = [];
  let parent = selected;
  while (!(await exists(parent))) {
    const next = dirname(parent);
    if (next === parent) return selected;
    tail.unshift(basename(parent));
    parent = next;
  }
  return join(await realpath(parent), ...tail);
}

export { decodeMarkdown, maxArchiveFiles, maxArchiveBytes } from "@anything2context/core/skill-zip";

export function rememberArchivePath(paths: Map<string, string>, segments: string[], directory = false) {
  try {
    rememberZipPath(paths, segments, directory);
  } catch (error) {
    if (error instanceof ZipError) throw new ContextStoreError(error.status, error.message);
    throw error;
  }
}

export async function readBoundedBody(response: Response, limit: number, message = "GitHub response exceeds import limits.") {
  try {
    const bytes = await boundedResponseBytes(response, limit, message);
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } catch (error) {
    if (error instanceof DownloadError) throw new ContextStoreError(error.status, error.message);
    throw error;
  }
}
