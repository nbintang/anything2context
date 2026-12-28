import { hasLayoutMarker } from "@/context/sources";
import { projectContextSources } from "@/context/sources";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { contextFolder, contextSegment } from "@anything2context/core";
import { createHash } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

export const maxFileBytes = 512 * 1024;

function isContextPath(parts: string[]) {
  return (
    /\.md$/i.test(parts.at(-1)!) &&
    parts.at(-1)!.toLowerCase() !== "skill.md" &&
    contextSegment(parts.at(-1)!) &&
    parts.slice(0, -1).every(contextFolder)
  );
}

export function validatePath(name: string) {
  const parts = name.split("/");
  if (!isContextPath(parts))
    throw new ContextStoreError(400, "Path konteks tidak valid.");
  return parts;
}

export async function inspect(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new ContextStoreError(404, "File konteks tidak ditemukan.");
    }
    throw error;
  }
}

export function makeRevision(source: string): string {
  return `"${createHash("sha256").update(source).digest("hex")}"`;
}

export function contextAccess(root: string) {
  async function checkRoot() {
    await safePath(root);
    if (!(await inspect(root)).isDirectory()) {
      throw new ContextStoreError(
        404,
        "Direktori .a2c harus berupa folder lokal.",
      );
    }
  }
  async function contextItem(name: string, kind: "document" | "folder") {
    const parts = name.split("/");
    if (kind === "folder") {
      if (!parts.every(contextFolder) || name.toLowerCase() === "context")
        throw new ContextStoreError(400, "Invalid Context folder path.");
      await checkLegacyPath(parts);
    } else {
      validatePath(name);
      await checkLegacyPath(parts);
    }
    await checkRoot();
    const target = await safePath(root, join(root, ...parts)).catch(() => {
      throw new ContextStoreError(
        400,
        "Context paths must stay inside the project and cannot contain symbolic links.",
      );
    });
    const info = await inspect(target);
    if (kind === "folder" ? !info.isDirectory() : !info.isFile())
      throw new ContextStoreError(404, "Context item not found.");
    if (
      kind === "folder" &&
      !(await projectContextSources(root)).folders.includes(name)
    )
      throw new ContextStoreError(404, "Context folder not found.");
    return target;
  }
  async function checkLegacyPath(parts: string[]) {
    if (
      parts.length > 1 &&
      parts[0]!.toLowerCase() === "context" &&
      (parts[0] !== "context" || (await hasLayoutMarker(root)))
    )
      throw new ContextStoreError(404, "Legacy Context is no longer active.");
  }
  return { checkRoot, contextItem, checkLegacyPath };
}

export async function newPath(parent: string, name: string) {
  if (
    (await readdir(parent)).some(
      (entry) =>
        entry.normalize("NFC").toLowerCase() ===
        name.normalize("NFC").toLowerCase(),
    )
  )
    throw new ContextStoreError(
      412,
      "A file or folder with that name already exists.",
    );
  return join(parent, name);
}
