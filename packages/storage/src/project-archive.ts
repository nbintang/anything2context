import { lstat, open, readdir } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { zipSync, type Zippable } from "fflate";
import { isPrivateMarkdown, scanSecrets } from "@contextant/core";
import { ContextStoreError } from "./context-store.js";
import { safePath } from "./workspace.js";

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
  /[<>:"/\\|?*]|[. ]$|^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;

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

export function projectArchiveName(project: string): string {
  const name = basename(project)
    .replace(/[^a-z0-9_-]+/gi, "-")
    .slice(0, 100)
    .replace(/^-+|-+$/g, "");
  return `${name || "project"}-context.zip`;
}

export async function createProjectArchive(
  project: string,
  options: { exclude?: readonly string[]; includePrivate?: boolean } = {},
): Promise<Uint8Array> {
  const root = await safePath(project);
  const files: Zippable = Object.create(null);
  const paths = new Map<string, string>();
  const excluded = options.exclude ?? [];
  let scanned = 0;
  let readBytes = 0;

  function limit() {
    return new ContextStoreError(
      413,
      "Project download exceeds 5,000 Markdown files or 64 MiB.",
    );
  }

  async function walk(dir: string) {
    const entries = await readdir(await safePath(root, dir), {
      withFileTypes: true,
    });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isExcludedArchiveSegment(entry.name))
        continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!excluded.some((other) => relative(path, other) === ""))
          await walk(path);
        continue;
      }
      if (!entry.isFile() || !/\.(?:md|markdown)$/i.test(entry.name)) continue;
      const segments = relative(root, path).split(sep);
      const name = segments.join("/");
      if (segments.some(isUnsafeArchiveSegment))
        throw new ContextStoreError(422, `Unsafe archive path: ${name}`);
      if (++scanned > maxArchiveFiles) throw limit();
      const file = await safePath(root, path);
      const stat = await lstat(file);
      if (!stat.isFile()) continue;
      const available = maxArchiveBytes - readBytes;
      if (stat.size > available) throw limit();
      const handle = await open(file, "r");
      let bytes: Buffer;
      try {
        const opened = await handle.stat();
        if (
          !opened.isFile() ||
          stat.dev !== opened.dev ||
          stat.ino !== opened.ino
        )
          throw new ContextStoreError(
            412,
            `File changed while preparing download: ${name}`,
          );
        if (opened.size > available) throw limit();
        bytes = Buffer.allocUnsafe(opened.size);
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await handle.read(
            bytes,
            offset,
            bytes.length - offset,
            null,
          );
          if (!bytesRead)
            throw new ContextStoreError(
              412,
              `File changed while preparing download: ${name}`,
            );
          offset += bytesRead;
        }
        const current = await handle.stat();
        if (current.size !== opened.size || current.mtimeMs !== opened.mtimeMs)
          throw new ContextStoreError(
            412,
            `File changed while preparing download: ${name}`,
          );
      } finally {
        await handle.close();
      }
      readBytes += bytes.byteLength;
      let source: string;
      try {
        source = decodeMarkdown(bytes);
      } catch {
        throw new ContextStoreError(
          422,
          `Save this Markdown as UTF-8 or UTF-16 with a BOM before exporting: ${name}`,
        );
      }
      let privateFile: boolean;
      try {
        privateFile = isPrivateMarkdown(source);
      } catch {
        throw new ContextStoreError(
          422,
          `Check the Markdown visibility metadata: ${name}`,
        );
      }
      if (privateFile && !options.includePrivate) continue;
      if (scanSecrets(source).length)
        throw new ContextStoreError(
          422,
          `Possible secret in Markdown: ${name}`,
        );
      rememberArchivePath(paths, segments);
      files[name] = bytes;
    }
  }

  await walk(root);
  if (!paths.size)
    throw new ContextStoreError(
      422,
      "No Markdown files are eligible for download.",
    );
  return zipSync(files, { level: 1, mtime: new Date(2000, 0, 1) });
}
