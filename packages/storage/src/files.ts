import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import {
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
  sep,
} from "node:path";

/** Direktori yang tidak pernah diperiksa saat mencari file konteks. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", ".git"]);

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
        if (entry.name.startsWith(".") && entry.name !== ".contextant") {
          continue;
        }
        if (SKIPPED_DIRS.has(entry.name)) continue;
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

export const maxArchiveFiles = 5_000;
export const maxArchiveBytes = 64 * 1024 * 1024;
const skipped = new Set([
  ".git",
  ".hg",
  ".svn",
  ".ssh",
  ".aws",
  ".gnupg",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".cache",
  "cache",
  ".next",
  ".pnpm-store",
  "private",
  "credentials",
  "secrets",
]);
const sensitive =
  /^(?:\.env(?:\.|$)|credentials?(?:[._-]|$)|secrets?(?:[._-]|$))/i;
const unsafeSegment =
  /[<>:"/\\|?*]|[. ]$|^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;

export function isExcludedArchiveSegment(segment: string): boolean {
  return skipped.has(segment.toLowerCase()) || sensitive.test(segment);
}

export function isUnsafeArchiveSegment(segment: string): boolean {
  return (
    !segment ||
    unsafeSegment.test(segment) ||
    Array.from(segment).some((character) => character.charCodeAt(0) < 32)
  );
}

export function rememberArchivePath(
  paths: Map<string, string>,
  segments: string[],
  directory = false,
) {
  for (let i = 1; i <= segments.length; i++) {
    const isDirectory = directory || i < segments.length;
    const path = segments.slice(0, i).join("/");
    const entry = isDirectory ? path + "/" : path;
    const portable = path.normalize("NFC").toLowerCase();
    const previous = paths.get(portable);
    if (previous !== undefined && (previous !== entry || !isDirectory))
      throw new ContextStoreError(
        422,
        `Conflicting archive path: ${segments.join("/")}`,
      );
    paths.set(portable, entry);
  }
}

export function decodeMarkdown(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  const source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (source.includes("\0")) throw new Error("Unexpected NUL");
  return source;
}
