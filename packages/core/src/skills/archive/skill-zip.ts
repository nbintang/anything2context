import { unzipSync } from "fflate";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/skills/archive/path-policy";

export const maxArchiveFiles = 5_000;
export const maxArchiveFileBytes = 48 * 1024 * 1024;
export const maxArchiveBytes = 64 * 1024 * 1024;
// Leave space for ZIP headers, path names and incompressible content.
export const maxArchiveDownloadBytes = 72 * 1024 * 1024;

export class ZipError extends Error {
  constructor(
    readonly status: 413 | 422,
    message: string,
  ) {
    super(message);
  }
}

export function rememberZipPath(
  paths: Map<string, string>,
  segments: string[],
  directory = false,
) {
  for (let i = 1; i <= segments.length; i++) {
    const isDirectory = directory || i < segments.length;
    const path = segments.slice(0, i).join("/");
    const entry = isDirectory ? path + "/" : path;
    const key = path.normalize("NFC").toLowerCase();
    const previous = paths.get(key);
    if (previous !== undefined && (previous !== entry || !isDirectory))
      throw new ZipError(
        422,
        "Conflicting archive path: " + segments.join("/"),
      );
    paths.set(key, entry);
  }
}

export function readSkillZip(
  archive: Uint8Array,
  options: {
    skipExcluded: boolean;
    select?: (path: string, directory: boolean) => boolean;
    inflate?: (path: string, size: number) => boolean;
    maxBytes?: number;
    maxFiles?: number;
    maxEntries?: number;
    maxFileBytes?: number;
  },
) {
  if (archive.byteLength > maxArchiveDownloadBytes)
    throw new ZipError(413, "The ZIP exceeds 72 MiB.");
  const paths = new Map<string, string>();
  const names = new Set<string>();
  const files = new Map<string, { size: number; mode: number }>();
  const directories: string[] = [];
  let total = 0;
  try {
    const extracted = unzipSync(archive, {
      filter(file) {
        const directory = file.name.endsWith("/");
        const segments = (directory ? file.name.slice(0, -1) : file.name).split(
          "/",
        );
        const kind = file.attrs >>> 28;
        const excluded = segments.some(isExcludedArchiveSegment);
        if (
          segments.length > 64 ||
          segments.some(isUnsafeArchiveSegment) ||
          (excluded && !options.skipExcluded) ||
          (kind !== 0 && kind !== (directory ? 4 : 8)) ||
          file.attrs & 0x400
        )
          throw new ZipError(
            422,
            "The ZIP contains an unsafe path or unsupported file type.",
          );
        if (
          names.size >=
          Math.min(maxArchiveFiles * 2, options.maxEntries ?? Infinity)
        )
          throw new ZipError(413, "The ZIP contains too many entries.");
        if (names.has(file.name))
          throw new ZipError(422, "Duplicate ZIP entry.");
        names.add(file.name);
        rememberZipPath(paths, segments, directory);
        if (excluded || options.select?.(file.name, directory) === false)
          return false;
        if (directory) {
          directories.push(file.name);
          return false;
        }
        if (file.compression !== 0 && file.compression !== 8)
          throw new ZipError(422, "Could not read the ZIP archive.");
        if (file.compression === 0 && file.size !== file.originalSize)
          throw new ZipError(422, "The ZIP has inconsistent file sizes.");
        if (file.originalSize > (options.maxFileBytes ?? maxArchiveBytes))
          throw new ZipError(
            413,
            "A ZIP file exceeds the per-file size limit.",
          );
        total += file.originalSize;
        if (
          files.size >=
            Math.min(maxArchiveFiles, options.maxFiles ?? Infinity) ||
          total > Math.min(maxArchiveBytes, options.maxBytes ?? Infinity)
        )
          throw new ZipError(
            413,
            "The ZIP exceeds 5,000 Markdown files or 64 MiB after extraction.",
          );
        files.set(file.name, {
          size: file.originalSize,
          mode: (file.attrs >>> 16) & 0o111,
        });
        return options.inflate?.(file.name, file.originalSize) ?? true;
      },
    });
    const contents = new Map(Object.entries(extracted));
    for (const [name, bytes] of contents) {
      if (bytes.byteLength !== files.get(name)?.size)
        throw new ZipError(422, "The ZIP has inconsistent file sizes.");
    }
    return { files, contents, directories };
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError(422, "Could not read the ZIP archive.");
  }
}

export function githubZipRoot(paths: Iterable<string>) {
  const roots = new Set<string>();
  for (const path of paths) {
    const slash = path.indexOf("/");
    if (slash < 1)
      throw new ZipError(422, "Unexpected repository archive layout.");
    roots.add(path.slice(0, slash));
  }
  if (roots.size !== 1)
    throw new ZipError(422, "Unexpected repository archive layout.");
  return roots.values().next().value!;
}

const parent = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));

export function skillZipPackages(
  files: Iterable<string>,
  directories: readonly string[],
  scope = "",
) {
  const paths = [...files];
  const manifestPaths = paths.filter(
    (path) => path === "SKILL.md" || path.endsWith("/SKILL.md"),
  );
  const packages = new Map(
    manifestPaths
      .map(parent)
      .filter(
        (path) => !scope || path === scope || path.startsWith(scope + "/"),
      )
      .sort()
      .map((path) => [
        path,
        { path, files: [] as string[], directories: [] as string[] },
      ]),
  );
  function owner(path: string) {
    while (path && !packages.has(path)) path = parent(path);
    return packages.get(path);
  }
  for (const file of paths) owner(parent(file))?.files.push(file);
  for (const directory of directories) {
    const path = directory.slice(0, -1);
    if (!packages.has(path)) owner(path)?.directories.push(path);
  }
  return packages.values();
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
