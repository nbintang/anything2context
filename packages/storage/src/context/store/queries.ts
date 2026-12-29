import {
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import {
  contextAccess,
  inspect,
  makeRevision,
  maxFileBytes,
  validatePath,
} from "@/context/store/access";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export function contextQueries(
  root: string,
  { checkRoot, checkLegacyPath }: ReturnType<typeof contextAccess>,
) {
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
    const path = await safePath(root, join(parent, file));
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
  };
}
