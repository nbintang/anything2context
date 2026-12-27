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
import {
  contextFolder,
  contextSegment,
  formatContextName,
  readContextSource,
  serializeYaml,
} from "@anything2context/core";
import {
  ContextStoreError,
  exists,
  safePath,
  writeFileAtomic,
} from "./files.js";
export { ContextStoreError } from "./files.js";
import { resolveContextHome } from "./context-home.js";
import {
  projectContextSources,
  projectContextId,
  readProjectContextSource,
} from "./project-context-source.js";

const maxFileBytes = 512 * 1024;

function isContextPath(parts: string[]) {
  return (
    /\.md$/i.test(parts.at(-1)!) &&
    parts.at(-1)!.toLowerCase() !== "skill.md" &&
    contextSegment(parts.at(-1)!) &&
    parts.slice(0, -1).every(contextFolder)
  );
}

function validatePath(name: string) {
  const parts = name.split("/");
  if (!isContextPath(parts))
    throw new ContextStoreError(400, "Path konteks tidak valid.");
  return parts;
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
      (parts[0] !== "context" ||
        (await exists(await safePath(root, join(root, "layout.yaml")))))
    )
      throw new ContextStoreError(404, "Legacy Context is no longer active.");
  }

  async function checkRenamedIds(from: string, to: string) {
    const { canonical, legacy } = await projectContextSources(root);
    const unchanged = new Set<string>();
    const renamed: string[] = [];
    for (const file of [...canonical, ...legacy]) {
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

  async function moveInventory(source: string) {
    const affected: string[] = [];
    const revisions: [string, number, number, number][] = [];
    async function visit(path: string) {
      const info = await lstat(path);
      if (!info.isFile() && !info.isDirectory())
        throw new ContextStoreError(400, "Context moves require regular files and folders.");
      const relativePath = relative(root, path).split(sep).join("/");
      affected.push(relativePath);
      revisions.push([relativePath, info.size, info.mtimeMs, info.ctimeMs]);
      if (info.isDirectory()) {
        for (const entry of (await readdir(path)).sort())
          await visit(await safePath(root, join(path, entry)));
      }
    }
    await visit(source);
    return { affected, revisions };
  }

  async function documentIds() {
    const { canonical, legacy } = await projectContextSources(root);
    const ids = new Set<string>();
    for (const file of [...canonical, ...legacy]) {
      const path = await safePath(root, file);
      try {
        const { document } = readProjectContextSource(
          await readFile(path),
          relative(root, path).split(sep).join("/"),
          (await lstat(path)).mtime,
        );
        ids.add(document.frontmatter.id);
      } catch {
        // Unreadable or invalid documents have no resolvable ID.
      }
    }
    return ids;
  }

  async function read(name: string) {
    const parts = validatePath(name);
    await checkLegacyPath(parts);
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
        "Dokumen tidak bisa dibuka. Periksa encoding UTF-8 dan format frontmatter.",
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
    createFolder(label: string, folder?: string) {
      return mutate(async () => {
        const name = formatContextName(label, "folder");
        await checkRoot();
        const parent =
          folder === undefined ? root : await contextItem(folder, "folder");
        const path = await newPath(parent, name);
        await createExclusive(
          () => mkdir(path),
          "A folder with that name already exists.",
        );
        return relative(root, path).split(sep).join("/");
      });
    },
    create(label: string, folder?: string) {
      return mutate(async () => {
        const id = formatContextName(label, "document");
        await checkRoot();
        const parent =
          folder === undefined ? root : await contextItem(folder, "folder");
        const path = await newPath(parent, id + ".md");
        const documentId = projectContextId(
          relative(root, path).split(sep).join("/"),
        );
        if ((await documentIds()).has(documentId))
          throw new ContextStoreError(412, "A Context document already uses this ID.");
        const source = `---\n${serializeYaml({ id: documentId, type: "context", scope: "project", visibility: "private", schema_version: 1, updated_at: new Date().toISOString().slice(0, 10) })}---\n\n# ${id.replaceAll("-", " ")}\n`;
        await createExclusive(
          () => writeFile(path, source, { flag: "wx", mode: 0o600 }),
          "A document with that name already exists.",
        );
        return relative(root, path).split(sep).join("/");
      });
    },
    duplicate(name: string) {
      return mutate(async () => {
        const current = await read(name);
        const parent = dirname(current.path);
        const entries = new Set((await readdir(parent)).map((entry) => entry.normalize("NFC").toLowerCase()));
        const ids = await documentIds();
        const stem = formatContextName(name.split("/").at(-1)!, "document");
        for (let index = 1; ; index++) {
          const suffix = index === 1 ? "-copy" : "-copy-" + index;
          const leaf = stem.slice(0, 80 - suffix.length).replace(/-$/, "") + suffix + ".md";
          const path = join(parent, leaf);
          const relativePath = relative(root, path).split(sep).join("/");
          const id = projectContextId(relativePath);
          if (entries.has(leaf) || ids.has(id)) continue;
          const source = current.prefix === "" || current.prefix === "\uFEFF"
            ? current.prefix + current.body
            : "---\n" + serializeYaml({ ...current.metadata, id }) + "---\n" + current.body;
          if (Buffer.byteLength(source) > maxFileBytes)
            throw new ContextStoreError(413, "Ukuran file konteks melebihi 512 KiB.");
          await createExclusive(
            () => writeFile(path, source, { flag: "wx", mode: current.mode }),
            "A document with that name already exists.",
          );
          return relativePath;
        }
      });
    },
    async list() {
      await checkRoot();
      const { canonical, legacy, folders } = await projectContextSources(root);
      const names = canonical.map((path) =>
        relative(root, path).split(sep).join("/"),
      );
      const canonicalPaths = new Set(names);
      for (const path of legacy) {
        const name = relative(root, path).split(sep).join("/");
        if (!canonicalPaths.has(name.slice("context/".length)))
          names.push(name);
      }
      return { files: names.sort(), folders };
    },
    read,
    readVersion,
    renameItem(name: string, nextName: string, kind: "document" | "folder") {
      return mutate(async () => {
        if (!nextName.trim() || /[/\\]/.test(nextName))
          throw new ContextStoreError(
            400,
            "Enter a Context item name without a folder path.",
          );
        const stem = formatContextName(nextName, kind);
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
    moveItem(name: string, folder: string, kind: "document" | "folder", approval?: string) {
      async function prepare() {
        const source = await contextItem(name, kind);
        const parent = folder ? await contextItem(folder, "folder") : root;
        if (parent === dirname(source) ||
            (kind === "folder" && (parent === source || parent.startsWith(source + sep))))
          throw new ContextStoreError(400, "Choose a different Context folder outside the source.");
        // Match on-disk spelling before deriving IDs and validating the target.
        let current = root;
        for (const part of name.split("/")) {
          if (!(await readdir(current)).includes(part))
            throw new ContextStoreError(404, "Context item not found.");
          current = join(current, part);
        }
        const leaf = name.split("/").at(-1)!;
        const path = folder ? folder + "/" + leaf : leaf;
        const target = await newPath(parent, leaf);
        await checkRenamedIds(name, path);
        const { affected, revisions } = await moveInventory(source);
        return { source, target, path, affected, token: makeRevision(JSON.stringify([name, path, revisions])) };
      }
      return mutate(async () => {
        const plan = await prepare();
        if (approval === undefined)
          return { path: plan.path, affected: plan.affected, token: plan.token };
        if (approval !== plan.token)
          throw new ContextStoreError(412, "Context contents changed. Review the move again.");
        await newPath(dirname(plan.target), plan.path.split("/").at(-1)!);
        await rename(plan.source, plan.target);
        return { path: plan.path };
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
            "Dokumen tidak bisa disimpan. Periksa format Markdown dan frontmatter.",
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
      (entry) => entry.normalize("NFC").toLowerCase() === name.normalize("NFC").toLowerCase(),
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
