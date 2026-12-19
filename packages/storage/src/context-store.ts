import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { readContextSource, serializeYaml } from "@contextant/core";
import { findMarkdownFiles, writeFileAtomic } from "./files.js";
import { resolveContextHome } from "./context-home.js";
import { exists, safePath } from "./workspace.js";

const maxFileBytes = 512 * 1024;
const ignoredDirectories = new Set(["node_modules", "dist", "build"]);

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
  let lastWrite: Promise<unknown> = Promise.resolve();

  async function checkRoot() {
    if (!(await inspect(root)).isDirectory()) {
      throw new ContextStoreError(
        404,
        "Direktori .contextant harus berupa folder lokal.",
      );
    }
  }

  async function read(name: string) {
    const parts = name.split("/");
    const file = parts.pop() ?? "";
    if (
      !file.endsWith(".md") ||
      [...parts, file].some(
        (part) => !part || /[\\:\0]/.test(part) || /[. ]$/.test(part),
      ) ||
      parts.some((part) => part.startsWith(".") || ignoredDirectories.has(part))
    ) {
      throw new ContextStoreError(400, "Path konteks tidak valid.");
    }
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
      const source = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      const parsed = readContextSource(source);
      return {
        path,
        mode: info.mode & 0o777,
        prefix: parsed.prefix,
        metadata: parsed.document.frontmatter,
        body: parsed.document.body,
        revision: makeRevision(source),
      };
    } catch {
      throw new ContextStoreError(
        422,
        "File harus berupa Markdown UTF-8 dengan frontmatter Contextant yang valid.",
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
    async create(id: string, scope: "global" | "project") {
      if (
        !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id) ||
        /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id)
      )
        throw new ContextStoreError(
          400,
          "Use 1–80 lowercase letters, numbers or hyphens for the document name.",
        );
      const folder = await safePath(root, join(root, "context"));
      // Introducing the canonical directory must not hide legacy resolver inputs.
      const canonical = await findMarkdownFiles(folder);
      const legacy = await findMarkdownFiles(
        await safePath(root, join(root, "global")),
      );
      const hasRootMarkdown =
        (await exists(root)) &&
        (await findMarkdownFiles(root)).some(
          (file) => !relative(root, file).includes(sep),
        );
      const name =
        !canonical.length && (legacy.length || hasRootMarkdown)
          ? `${id}.md`
          : `context/${id}.md`;
      const path = await safePath(root, join(root, name));
      const source = `---\n${serializeYaml({ id, type: "context", scope, visibility: "private", schema_version: 1, updated_at: new Date().toISOString().slice(0, 10) })}---\n\n# ${id.replaceAll("-", " ")}\n`;
      await mkdir(name.startsWith("context/") ? folder : root, {
        recursive: true,
      });
      try {
        await writeFile(path, source, { flag: "wx", mode: 0o600 });
      } catch (error) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "EEXIST"
        )
          throw new ContextStoreError(
            412,
            "A document with that name already exists.",
          );
        throw error;
      }
      return name;
    },
    async list() {
      try {
        await checkRoot();
      } catch (error) {
        if (error instanceof ContextStoreError && error.status === 404)
          return [];
        throw error;
      }
      return (await findMarkdownFiles(root)).map((path) =>
        relative(root, path).split(sep).join("/"),
      );
    },
    read,
    readVersion,
    write(name: string, revision: string, body: string) {
      const operation = lastWrite.then(async () => {
        const current = await readVersion(name, revision);
        if (current.body === body) return current.revision;
        const separator = body && !current.prefix.endsWith("\n") ? "\n" : "";
        const source = current.prefix + separator + body;
        if (Buffer.byteLength(source) > maxFileBytes) {
          throw new ContextStoreError(
            413,
            "Ukuran file konteks melebihi 512 KiB.",
          );
        }
        await writeFileAtomic(current.path, source, current.mode);
        return makeRevision(source);
      });
      lastWrite = operation.catch(() => undefined);
      return operation;
    },
  };
}
