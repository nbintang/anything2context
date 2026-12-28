import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  boundedResponseBytes,
  DownloadError,
} from "@anything2context/core/github-zip";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  link,
  open,
  readdir,
  readFile,
  rename,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

/** Direktori yang tidak pernah diperiksa saat mencari file konteks. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", ".git"]);

export function isMarkdownDiscoveryDirectory(name: string) {
  return (
    (!name.startsWith(".") || name === ".a2c" || name === ".contextant") &&
    !SKIPPED_DIRS.has(name)
  );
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
  exclusive = false,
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
    if (exclusive) await link(tmp, path);
    else await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

export async function readBoundedBody(
  response: Response,
  limit: number,
  message = "GitHub response exceeds import limits.",
) {
  try {
    const bytes = await boundedResponseBytes(response, limit, message);
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } catch (error) {
    if (error instanceof DownloadError)
      throw new ContextStoreError(error.status, error.message);
    throw error;
  }
}

export async function optional(path: string) {
  return (await exists(path))
    ? readFile(await safePath(dirname(path), path), "utf8")
    : undefined;
}

export async function readBoundedFile(
  path: string,
  limit: number,
  errors: { tooLarge: string; changed: string },
) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    if (size > limit) throw new Error(errors.tooLarge);
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        size - offset,
        offset,
      );
      if (!bytesRead) throw new Error(errors.changed);
      offset += bytesRead;
    }
    const extra = await file.read(Buffer.alloc(1), 0, 1, size);
    if (extra.bytesRead) throw new Error(errors.changed);
    return bytes;
  } finally {
    await file.close();
  }
}
