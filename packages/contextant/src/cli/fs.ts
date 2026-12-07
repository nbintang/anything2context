import { randomUUID } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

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

export async function readTextFile(path: string): Promise<string> {
  return readFile(path, "utf8");
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Tulis file secara atomik: tulis ke file sementara di direktori yang sama,
 * lalu rename. Parent directory dibuat bila belum ada.
 */
export async function writeFileAtomic(
  path: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${randomUUID()}`;
  try {
    await writeFile(tmp, content, { encoding: "utf8", flag: "wx" });
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

/** Hapus direktori kosong yang ditinggalkan setelah file di dalamnya dihapus. */
export async function removeEmptyDirsUpTo(root: string, target: string) {
  let dir = dirname(target);
  const stop = dirname(root);
  while (dir !== stop && dir.startsWith(root)) {
    try {
      await rm(dir, { recursive: false });
    } catch {
      return;
    }
    dir = dirname(dir);
  }
}

/** Direktori contoh untuk `init`, relatif terhadap root proyek. */
export const INIT_DIR = ".contextant";

/** Path file contoh yang dibuat `contextant init`. */
export const INIT_FILE = `${INIT_DIR}/context.md`;

export function initTemplate(now: Date): string {
  const date = now.toISOString().slice(0, 10);
  return `---
id: project-context
type: context
scope: project
visibility: private
schema_version: 1
updated_at: ${date}
---

# Project Context

## Overview

Describe what this project does and why it exists.

## Tech Stack

- Runtime:
- Language:
- Framework:
- Package manager:

## Conventions

- 

## Commands

\`\`\`bash
# build / test / lint
\`\`\`

## AI Agent Instructions

- Read existing code before changing it.
- Do not modify unrelated files.
- Run the relevant tests after changes.
`;
}

/** Apakah path berada di dalam root (inklusif)? */
export function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !rel.includes(sep + ".."));
}
