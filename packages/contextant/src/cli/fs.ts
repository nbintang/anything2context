export { findMarkdownFiles, writeFileAtomic } from "@contextant/storage";
import { readFile, stat, rm } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";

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
