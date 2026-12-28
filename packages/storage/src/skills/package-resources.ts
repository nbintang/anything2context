import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { scanSecrets } from "@anything2context/core";
import { maxFilePreviewBytes } from "@anything2context/core/file-preview";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, opendir, readdir } from "node:fs/promises";
import { join } from "node:path";

export const key = (name: string) => name.normalize("NFC").toLowerCase();

export const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

export const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const invalid = (message: string) => new ContextStoreError(422, message);

export const stale = () =>
  new ContextStoreError(
    412,
    "Skills changed. Review a fresh preview before applying.",
  );

export interface Resource {
  path: string;
  bytes: Buffer;
  mode: number;
  modified?: number;
  size?: number;
}

export async function readPackageResources(
  project: string,
  path: string,
  budget: { bytes: number; files: number },
  external?: { metadataOnly: boolean },
  preview?: { file: string; download: boolean },
) {
  const files: Resource[] = [];
  const directories: string[] = [];
  const packagePath = join(project, path);

  async function walk(parent: string, prefix = "") {
    const safe = await safePath(project, parent);
    const entries = external
      ? []
      : await readdir(safe, { withFileTypes: true });
    if (external) {
      for await (const entry of await opendir(safe)) {
        if (entries.length >= maxArchiveFiles)
          throw invalid("Skill package directory has too many entries.");
        entries.push(entry);
      }
    }
    const names = new Set<string>();
    for (const entry of entries.sort((a, b) => order(a.name, b.name))) {
      const rel = prefix + entry.name;
      if (
        rel.split("/").length > 64 ||
        isUnsafeArchiveSegment(entry.name) ||
        (external && isExcludedArchiveSegment(entry.name)) ||
        names.has(key(entry.name))
      )
        throw invalid(`Unsafe or conflicting skill resource: ${path}/${rel}`);
      names.add(key(entry.name));
      const full = await safePath(project, join(parent, entry.name));
      if (entry.isDirectory()) {
        if (external && (await exists(join(full, "SKILL.md")))) continue;
        if (directories.length >= maxArchiveFiles)
          throw invalid("Skill package has too many directories.");
        directories.push(rel);
        await walk(full, rel + "/");
      } else if (entry.isFile()) {
        const before = await lstat(full, { bigint: true });
        if (
          !before.isFile() ||
          ((external || preview?.file === rel) && before.nlink !== 1n) ||
          (external && rel === "SKILL.md" && before.size > 512n * 1024n) ||
          ++budget.files > maxArchiveFiles ||
          before.size > maxArchiveBytes - budget.bytes
        )
          throw invalid("Skill scan exceeds 5,000 files or 64 MiB.");
        if (
          (external?.metadataOnly && rel !== "SKILL.md") ||
          (preview &&
            (rel !== preview.file ||
              (!preview.download && before.size > maxFilePreviewBytes) ||
              rel.split("/").some(isExcludedArchiveSegment)))
        ) {
          budget.bytes += Number(before.size);
          files.push({
            path: rel,
            bytes: Buffer.alloc(0),
            size: Number(before.size),
            mode: Number(before.mode & 0o777n),
            modified: Number(before.mtimeMs),
          });
          continue;
        }
        const handle = await open(
          full,
          constants.O_RDONLY |
            (constants.O_NOFOLLOW ?? 0) |
            (external || preview ? (constants.O_NONBLOCK ?? 0) : 0),
        );
        try {
          const opened = await handle.stat({ bigint: true });
          if (
            !opened.isFile() ||
            opened.ino !== before.ino ||
            opened.dev !== before.dev ||
            ((external || preview) && opened.nlink !== 1n) ||
            opened.size !== before.size
          )
            throw stale();
          const bytes = Buffer.alloc(Number(opened.size));
          const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
          const after = await handle.stat({ bigint: true });
          if (
            bytesRead !== bytes.length ||
            after.mtimeNs !== opened.mtimeNs ||
            after.size !== opened.size
          )
            throw stale();
          // Recheck the path after reading, including all ancestors.
          const current = await lstat(await safePath(project, full), {
            bigint: true,
          });
          if (
            current.ino !== opened.ino ||
            current.dev !== opened.dev ||
            current.mtimeNs !== opened.mtimeNs ||
            ((external || preview) && current.nlink !== 1n)
          )
            throw stale();
          budget.bytes += bytes.length;
          files.push({
            path: rel,
            bytes,
            mode: Number(opened.mode & 0o777n),
            modified: Number(opened.mtimeMs),
          });
        } finally {
          await handle.close();
        }
      } else {
        throw invalid(`Unsupported skill resource: ${path}/${rel}`);
      }
    }
  }

  try {
    await walk(packagePath);
  } catch (error) {
    if (!preview || error instanceof ContextStoreError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT")
      throw new ContextStoreError(404, "A package resource is missing.");
    if (code === "EACCES" || code === "EPERM")
      throw new ContextStoreError(403, "Cannot read this package resource.");
    throw invalid(
      "Could not open the package resources. Check permissions and remove symbolic links or junctions.",
    );
  }
  return { files, directories };
}

export const maxSkillTextBytes = 512 * 1024;

export function restrictedResource(file: Resource) {
  return (
    file.path.split("/").some(isExcludedArchiveSegment) ||
    skillResourceHasSecret(file.bytes)
  );
}

export function resourceRevision(item: {
  files: Resource[];
  directories: string[];
}) {
  return digest(
    JSON.stringify([
      item.directories,
      item.files.map((file) => [file.path, digest(file.bytes), file.mode]),
    ]),
  );
}

export function textResource(file?: Resource) {
  if (!file || file.bytes.length > maxSkillTextBytes) return;
  try {
    return decodeMarkdown(file.bytes);
  } catch {
    return;
  }
}

export function textEncoding(file: Resource) {
  if (file.bytes[0] === 255 && file.bytes[1] === 254) return "UTF-16 LE";
  if (file.bytes[0] === 254 && file.bytes[1] === 255) return "UTF-16 BE";
  return file.bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]))
    ? "UTF-8 BOM"
    : "UTF-8";
}

export function encodeSkillText(text: string, file: Resource) {
  switch (textEncoding(file)) {
    case "UTF-16 LE":
      return Buffer.from("\uFEFF" + text, "utf16le");
    case "UTF-16 BE":
      return Buffer.from("\uFEFF" + text, "utf16le").swap16();
    case "UTF-8 BOM":
      return Buffer.from("\uFEFF" + text);
    default:
      return Buffer.from(text);
  }
}

export function skillResourceHasSecret(bytes: Uint8Array) {
  let source: string;
  try {
    source = decodeMarkdown(bytes);
  } catch {
    // Scan printable runs in binary assets as well as regular text.
    source = Buffer.from(bytes)
      .toString("latin1")
      // oxlint-disable-next-line eslint/no-control-regex
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\xff]+/g, "\n");
  }
  return scanSecrets(source).length > 0;
}
