import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Direktori yang tidak pernah diperiksa saat mencari file konteks. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", ".git"]);

export async function findMarkdownFiles(root: string): Promise<string[]> {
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
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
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
  content: string,
  mode?: number,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${randomUUID()}`;
  try {
    await writeFile(tmp, content, { encoding: "utf8", flag: "wx", mode });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
