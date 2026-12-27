import {
  projectContextId,
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import {
  contextAccess,
  makeRevision,
  maxFileBytes,
  newPath,
} from "@/context/store/access";
import { contextQueries } from "@/context/store/queries";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  formatContextName,
  readContextSource,
  serializeYaml,
} from "@anything2context/core";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

export function contextMutations(
  root: string,
  mutate: <T>(change: () => Promise<T>) => Promise<T>,
  { checkRoot, contextItem }: ReturnType<typeof contextAccess>,
  { read, readVersion }: ReturnType<typeof contextQueries>,
) {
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
  return {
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
          throw new ContextStoreError(
            412,
            "A Context document already uses this ID.",
          );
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
        const entries = new Set(
          (await readdir(parent)).map((entry) =>
            entry.normalize("NFC").toLowerCase(),
          ),
        );
        const ids = await documentIds();
        const stem = formatContextName(name.split("/").at(-1)!, "document");
        for (let index = 1; ; index++) {
          const suffix = index === 1 ? "-copy" : "-copy-" + index;
          const leaf =
            stem.slice(0, 80 - suffix.length).replace(/-$/, "") +
            suffix +
            ".md";
          const path = join(parent, leaf);
          const relativePath = relative(root, path).split(sep).join("/");
          const id = projectContextId(relativePath);
          if (entries.has(leaf) || ids.has(id)) continue;
          const source =
            current.prefix === "" || current.prefix === "\uFEFF"
              ? current.prefix + current.body
              : "---\n" +
                serializeYaml({ ...current.metadata, id }) +
                "---\n" +
                current.body;
          if (Buffer.byteLength(source) > maxFileBytes)
            throw new ContextStoreError(
              413,
              "Ukuran file konteks melebihi 512 KiB.",
            );
          await createExclusive(
            () => writeFile(path, source, { flag: "wx", mode: current.mode }),
            "A document with that name already exists.",
          );
          return relativePath;
        }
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

export async function createExclusive(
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
