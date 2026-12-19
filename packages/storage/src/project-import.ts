import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { unzipSync } from "fflate";
import { isPrivateMarkdown, parseSkill, scanSecrets } from "@contextant/core";
import { ContextStoreError } from "./context-store.js";
import { findMarkdownFiles } from "./files.js";
import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
  rememberArchivePath,
} from "./project-archive.js";
import {
  addProject,
  importedProjectsPath,
  registeredProjects,
} from "./project-registry.js";
import { initialize, loadLayer, safePath } from "./workspace.js";

// Leave space for ZIP headers, path names and incompressible content.
export const maxProjectImportBytes = 72 * 1024 * 1024;

function readArchive(archive: Uint8Array): Record<string, Uint8Array> {
  const paths = new Map<string, string>();
  const expected = new Map<string, number>();
  let total = 0;
  let entries = 0;
  try {
    const files = unzipSync(archive, {
      filter(file) {
        const directory = file.name.endsWith("/");
        const segments = (directory ? file.name.slice(0, -1) : file.name).split(
          "/",
        );
        const kind = file.attrs >>> 28;
        if (
          segments.length > 64 ||
          segments.some(
            (segment) =>
              isUnsafeArchiveSegment(segment) ||
              isExcludedArchiveSegment(segment),
          ) ||
          (kind !== 0 && kind !== (directory ? 4 : 8)) ||
          file.attrs & 0x400
        )
          throw new ContextStoreError(
            422,
            "The ZIP contains an unsafe path or unsupported file type.",
          );
        if (++entries > maxArchiveFiles * 2)
          throw new ContextStoreError(
            413,
            "The ZIP contains too many entries.",
          );
        rememberArchivePath(paths, segments, directory);
        if (directory) return false;
        if (!/\.(?:md|markdown)$/i.test(file.name))
          throw new ContextStoreError(
            422,
            "Import accepts ZIP archives containing Markdown files only.",
          );
        if (file.compression === 0 && file.size !== file.originalSize)
          throw new ContextStoreError(
            422,
            "The ZIP has inconsistent file sizes.",
          );
        total += file.originalSize;
        if (expected.size >= maxArchiveFiles || total > maxArchiveBytes)
          throw new ContextStoreError(
            413,
            "The ZIP exceeds 5,000 Markdown files or 64 MiB after extraction.",
          );
        expected.set(file.name, file.originalSize);
        return true;
      },
    });
    if (!expected.size)
      throw new ContextStoreError(
        422,
        "The ZIP does not contain Markdown files.",
      );
    for (const [name, size] of expected) {
      const bytes = files[name];
      if (!bytes || bytes.byteLength !== size)
        throw new ContextStoreError(
          422,
          "The ZIP has inconsistent file sizes.",
        );
      let source: string;
      try {
        source = decodeMarkdown(bytes);
        isPrivateMarkdown(source);
      } catch {
        throw new ContextStoreError(
          422,
          `Check the Markdown encoding or visibility: ${name}`,
        );
      }
      if (scanSecrets(source).length)
        throw new ContextStoreError(
          422,
          `Possible secret in Markdown: ${name}`,
        );
    }
    return files;
  } catch (error) {
    if (error instanceof ContextStoreError) throw error;
    throw new ContextStoreError(422, "Could not read the ZIP archive.");
  }
}

export async function importProjectArchive(
  home: string,
  name: string,
  archive: Uint8Array,
) {
  if (archive.byteLength > maxProjectImportBytes)
    throw new ContextStoreError(413, "The ZIP exceeds 72 MiB.");
  const projectName = name.trim();
  if (
    !projectName ||
    projectName.length > 120 ||
    Array.from(projectName).some((character) => character.charCodeAt(0) < 32)
  )
    throw new ContextStoreError(
      400,
      "Enter a project name between 1 and 120 characters.",
    );

  const files = readArchive(archive);
  const parent = await safePath(home, importedProjectsPath(home));
  await mkdir(parent, { recursive: true });
  const slug = projectName
    .replace(/[^a-z0-9_-]+/gi, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  const project = await mkdtemp(join(parent, `${slug || "project"}-`));
  try {
    for (const [name, bytes] of Object.entries(files)) {
      const path = await safePath(project, join(project, ...name.split("/")));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    }
    const hasContext = Object.keys(files).some(
      (name) => name.startsWith(".contextant/context/") && name.endsWith(".md"),
    );
    const contextRoot = join(project, ".contextant");
    await initialize(contextRoot, "project", {
      inheritGlobal: false,
      defaultContext: !hasContext,
    });
    try {
      await loadLayer(contextRoot, "project");
      for (const path of await findMarkdownFiles(join(contextRoot, "skills"))) {
        if (basename(path) === "SKILL.md")
          parseSkill(
            await readFile(await safePath(contextRoot, path), "utf8"),
            path,
            "project",
          );
      }
    } catch {
      throw new ContextStoreError(
        422,
        "Review the imported context and skill frontmatter before importing again.",
      );
    }
    return await addProject(home, { path: project, name: projectName });
  } catch (error) {
    const registered = await registeredProjects(home).catch(() => undefined);
    if (registered && !registered.includes(project))
      await rm(await safePath(parent, project), {
        recursive: true,
        force: true,
      });
    throw error;
  }
}
