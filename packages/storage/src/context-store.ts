import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { readContextSource, serializeYaml } from "@contextant/core";
import { writeFileAtomic } from "./files.js";
import { resolveContextHome } from "./context-home.js";
import {
  projectContextId,
  readProjectContextSource,
} from "./project-context-source.js";
import { projectContextSources, safePath } from "./workspace.js";

const maxFileBytes = 512 * 1024;
const ignoredDirectories = new Set(["node_modules", "dist", "build"]);
const reservedName = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i;

function safeSegment(name: string) {
  return (
    !!name &&
    !name.startsWith(".") &&
    !/[<>:"/\\|?*]|[. ]$/.test(name) &&
    !Array.from(name).some((character) => character.charCodeAt(0) < 32) &&
    !reservedName.test(name)
  );
}

function validateName(name: string) {
  if (
    !/^[a-z0-9][a-z0-9-]{0,79}$/.test(name) ||
    !safeSegment(name) ||
    ignoredDirectories.has(name)
  )
    throw new ContextStoreError(
      400,
      "Use 1–80 lowercase letters, numbers or hyphens for the name.",
    );
}

function isContextPath(parts: string[]) {
  return (
    (parts.length === 1 || parts[0] === "context") &&
    parts.at(-1)!.endsWith(".md") &&
    parts.every(safeSegment) &&
    !parts
      .slice(0, -1)
      .some((part) => ignoredDirectories.has(part.toLowerCase()))
  );
}

function validatePath(name: string) {
  const parts = name.split("/");
  if (!isContextPath(parts))
    throw new ContextStoreError(400, "Path konteks tidak valid.");
  return parts;
}

export class ContextStoreError extends Error {
  constructor(
    readonly status: 400 | 404 | 412 | 413 | 422,
    message: string,
  ) {
    super(message);
  }
}

async function inspect(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new ContextStoreError(404, "File konteks tidak ditemukan.");
    }
    throw error;
  }
}

function makeRevision(source: string): string {
  return `"${createHash("sha256").update(source).digest("hex")}"`;
}

export function createContextStore(home?: string) {
  const root = resolveContextHome(home);
  const contextRoot = join(root, "context");
  let lastWrite: Promise<unknown> = Promise.resolve();

  function mutate<T>(change: () => Promise<T>) {
    const operation = lastWrite.then(change);
    lastWrite = operation.catch(() => undefined);
    return operation;
  }

  async function checkRoot() {
    await safePath(root);
    if (!(await inspect(root)).isDirectory()) {
      throw new ContextStoreError(
        404,
        "Direktori .contextant harus berupa folder lokal.",
      );
    }
  }

  async function contextItem(name: string, kind: "document" | "folder") {
    const parts = name.split("/");
    if (kind === "folder") {
      const [directory, leaf] = parts;
      if (
        directory !== "context" ||
        parts.length !== 2 ||
        !safeSegment(leaf!) ||
        ignoredDirectories.has(leaf!.toLowerCase())
      )
        throw new ContextStoreError(400, "Invalid Context folder path.");
    } else {
      validatePath(name);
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
    if (parts.length === 1) {
      const { legacy } = await projectContextSources(root);
      if (!legacy.some(({ source }) => source === target))
        throw new ContextStoreError(404, "Context document not found.");
    }
    return target;
  }

  async function checkRenamedIds(from: string, to: string) {
    if (!from.startsWith("context/")) return;
    const { canonical, legacy } = await projectContextSources(root);
    const unchanged = new Set(
      legacy.map(({ document }) => document.frontmatter.id),
    );
    const renamed: string[] = [];
    for (const file of canonical) {
      const name = relative(root, file).split(sep).join("/");
      const path = await safePath(root, file);
      const bytes = await readFile(path);
      const { mtime } = await lstat(path);
      try {
        const { document, prefix } = readProjectContextSource(
          bytes,
          name,
          mtime,
        );
        const usesPathId = prefix === "" || prefix === "\uFEFF";
        if (usesPathId && (name === from || name.startsWith(from + "/")))
          renamed.push(projectContextId(to + name.slice(from.length)));
        else unchanged.add(document.frontmatter.id);
      } catch {
        // Invalid documents have no resolvable ID, but can still be renamed.
      }
    }
    if (renamed.some((id) => unchanged.has(id)))
      throw new ContextStoreError(
        412,
        "A Context document already uses this ID.",
      );
  }

  async function read(name: string) {
    const parts = validatePath(name);
    const file = parts.pop()!;
    await checkRoot();
    let parent = root;
    for (const part of parts) {
      parent = join(parent, part);
      if (!(await inspect(parent)).isDirectory()) {
        throw new ContextStoreError(404, "Folder konteks tidak ditemukan.");
      }
    }
    const path = join(parent, file);
    const info = await inspect(path);
    if (!info.isFile())
      throw new ContextStoreError(404, "File konteks tidak ditemukan.");
    if (info.size > maxFileBytes) {
      throw new ContextStoreError(413, "Ukuran file konteks melebihi 512 KiB.");
    }
    const bytes = await readFile(path);
    if (bytes.length > maxFileBytes) {
      throw new ContextStoreError(413, "Ukuran file konteks melebihi 512 KiB.");
    }
    try {
      const parsed = readProjectContextSource(bytes, name, info.mtime);
      return {
        path,
        mode: info.mode & 0o777,
        prefix: parsed.prefix,
        metadata: parsed.document.frontmatter,
        body: parsed.document.body,
        revision: makeRevision(parsed.source),
      };
    } catch {
      throw new ContextStoreError(
        422,
        "Encoding Markdown atau frontmatter proyek tidak valid.",
      );
    }
  }

  async function readVersion(name: string, revision: string) {
    const context = await read(name);
    if (revision !== context.revision) {
      throw new ContextStoreError(
        412,
        "File berubah sejak dibuka. Muat ulang sebelum menyimpan.",
      );
    }
    return context;
  }

  return {
    createFolder(name: string) {
      return mutate(async () => {
        validateName(name);
        await checkRoot();
        await mkdir(await safePath(root, contextRoot), { recursive: true });
        const path = await newPath(contextRoot, name);
        await createExclusive(
          () => mkdir(path),
          "A folder with that name already exists.",
        );
        return `context/${name}`;
      });
    },
    create(id: string, folder?: string) {
      return mutate(async () => {
        validateName(id);
        await checkRoot();
        let parent = await safePath(root, contextRoot);
        if (folder !== undefined) {
          if (
            !safeSegment(folder) ||
            ignoredDirectories.has(folder.toLowerCase())
          )
            throw new ContextStoreError(400, "Choose a single Context folder.");
          const actual = await readdir(parent).catch((error): string[] => {
            if (error.code === "ENOENT") return [];
            throw error;
          });
          if (!actual.includes(folder))
            throw new ContextStoreError(404, "Context folder not found.");
          parent = join(parent, folder);
          if (!(await inspect(parent)).isDirectory())
            throw new ContextStoreError(400, "Choose a Context folder.");
        } else await mkdir(parent, { recursive: true });
        const path = await newPath(parent, id + ".md");
        const documentId = folder ? `${folder}/${id}` : id;
        const { canonical, legacy } = await projectContextSources(root);
        const hasId = (metadata: { scope: string; id: string }) =>
          metadata.scope === "project" && metadata.id === documentId;
        const idConflict = () =>
          new ContextStoreError(
            412,
            "A Context document already uses this ID.",
          );
        if (legacy.some(({ document }) => hasId(document.frontmatter)))
          throw idConflict();
        for (const source of canonical) {
          const text = await readFile(await safePath(root, source), "utf8");
          let metadata;
          try {
            metadata = readContextSource(text).document.frontmatter;
          } catch {
            continue;
          }
          if (hasId(metadata)) throw idConflict();
        }
        const source = `---\n${serializeYaml({ id: documentId, type: "context", scope: "project", visibility: "private", schema_version: 1, updated_at: new Date().toISOString().slice(0, 10) })}---\n\n# ${id.replaceAll("-", " ")}\n`;
        await createExclusive(
          () => writeFile(path, source, { flag: "wx", mode: 0o600 }),
          "A document with that name already exists.",
        );
        return relative(root, path).split(sep).join("/");
      });
    },
    async list() {
      await checkRoot();
      const { canonical, legacy } = await projectContextSources(root);
      const entries = await readdir(await safePath(root, contextRoot), {
        withFileTypes: true,
      }).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      const files = [...canonical, ...legacy.map(({ source }) => source)]
        .map((path) => relative(root, path).split(sep).join("/"))
        .filter((path) => isContextPath(path.split("/")));
      const folders = entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            safeSegment(entry.name) &&
            !ignoredDirectories.has(entry.name.toLowerCase()),
        )
        .map(({ name }) => `context/${name}`);
      return { files: files.sort(), folders: folders.sort() };
    },
    read,
    readVersion,
    renameItem(name: string, nextName: string, kind: "document" | "folder") {
      return mutate(async () => {
        const stem =
          kind === "document" ? nextName.replace(/\.md$/i, "") : nextName;
        validateName(stem);
        const source = await contextItem(name, kind);
        // Derived IDs use the on-disk spelling even on case-insensitive volumes.
        let parent = root;
        for (const part of name.split("/")) {
          if (!(await readdir(parent)).includes(part))
            throw new ContextStoreError(404, "Context item not found.");
          parent = join(parent, part);
        }
        const leaf = kind === "document" ? stem + ".md" : stem;
        const nextPath = name.slice(0, name.lastIndexOf("/") + 1) + leaf;
        if (name === nextPath) return nextPath;
        await checkRenamedIds(name, nextPath);
        const target = await newPath(dirname(source), leaf);
        await rename(source, target);
        return nextPath;
      });
    },
    moveToTrash(name: string, kind: "document" | "folder") {
      return mutate(async () => {
        const target = await contextItem(name, kind);
        const trash = await safePath(root, join(root, "private", "trash"));
        await mkdir(trash, { recursive: true, mode: 0o700 });
        const batch = await mkdtemp(join(trash, "context-"));
        const destination = join(batch, name.split("/").at(-1)!);
        try {
          await rename(target, destination);
        } catch (error) {
          await rmdir(batch).catch(() => undefined);
          throw error;
        }
        return relative(root, destination).split(sep).join("/");
      });
    },
    write(name: string, revision: string, body: string) {
      return mutate(async () => {
        const current = await readVersion(name, revision);
        if (current.body === body) return current.revision;
        const separator =
          body && current.prefix.trim() && !current.prefix.endsWith("\n")
            ? "\n"
            : "";
        const source = current.prefix + separator + body;
        if (Buffer.byteLength(source) > maxFileBytes) {
          throw new ContextStoreError(
            413,
            "Ukuran file konteks melebihi 512 KiB.",
          );
        }
        try {
          if (
            source.includes("\0") ||
            readContextSource(source, current.metadata).document.frontmatter
              .scope !== "project"
          )
            throw new Error("Invalid project Markdown");
        } catch {
          throw new ContextStoreError(
            422,
            "Markdown atau frontmatter proyek tidak valid.",
          );
        }
        await writeFileAtomic(current.path, source, current.mode);
        return makeRevision(source);
      });
    },
  };
}

async function newPath(parent: string, name: string) {
  if (
    (await readdir(parent)).some(
      (entry) => entry.normalize("NFC").toLowerCase() === name,
    )
  )
    throw new ContextStoreError(
      412,
      "A file or folder with that name already exists.",
    );
  return join(parent, name);
}

async function createExclusive(
  operation: () => Promise<unknown>,
  message: string,
) {
  try {
    await operation();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST")
      throw new ContextStoreError(412, message);
    throw error;
  }
}
