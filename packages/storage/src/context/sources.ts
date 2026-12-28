import { applicationFile } from "@/filesystem/application-file";
import { exists, safePath } from "@/filesystem/paths";
import {
  contextFolder,
  contextSegment,
  readContextSource,
} from "@anything2context/core";
import { lstat, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export const layoutMarker = "layout.toml";

export async function hasLayoutMarker(home: string) {
  return !!(await applicationFile(home, join(home, layoutMarker))).sourcePath;
}

export const legacyContext = "context";

export function projectContextId(name: string) {
  return name.replace(/^context\//, "").replace(/\.md$/i, "");
}

export function readProjectContextSource(
  bytes: Uint8Array,
  name: string,
  modifiedAt: Date,
  scope: "global" | "project" = "project",
) {
  const source = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes);
  if (source.includes("\0")) throw new Error("Unexpected NUL in Markdown");

  const parsed = readContextSource(source, {
    id: projectContextId(name),
    type: "context",
    scope,
    schema_version: 2,
    updated_at: modifiedAt.toISOString(),
  });
  if (parsed.document.frontmatter.scope !== scope)
    throw new Error(`Expected ${scope} scope`);
  return { source, ...parsed };
}

export async function projectContextSources(
  home: string,
  includeLegacy = true,
) {
  const canonical: string[] = [];
  const legacy: string[] = [];
  const folders: string[] = [];

  async function walk(directory: string, output: string[], depth: number) {
    for (const entry of await readdir(await safePath(home, directory), {
      withFileTypes: true,
    })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory() && contextFolder(entry.name)) {
        if (depth === 0 && entry.name.toLowerCase() === legacyContext) continue;
        folders.push(relative(home, path).split(sep).join("/"));
        await walk(path, output, depth + 1);
      } else if (
        entry.isFile() &&
        contextSegment(entry.name) &&
        /\.md$/i.test(entry.name) &&
        entry.name.toLowerCase() !== "skill.md"
      ) {
        output.push(path);
      }
    }
  }

  if (await exists(home)) {
    await walk(home, canonical, 0);
    const old = join(home, legacyContext);
    if (
      includeLegacy &&
      !(await hasLayoutMarker(home)) &&
      (await exists(old)) &&
      (await lstat(old)).isDirectory()
    ) {
      await walk(old, legacy, 1);
    }
  }
  return {
    canonical: canonical.sort(),
    legacy: legacy.sort(),
    folders: folders.sort(),
  };
}
