import {
  projectContextId,
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import { contextAccess, makeRevision, newPath } from "@/context/store/access";
import { createExclusive } from "@/context/store/mutations";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { formatContextName } from "@anything2context/core";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rmdir,
} from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

export function contextTree(
  root: string,
  mutate: <T>(change: () => Promise<T>) => Promise<T>,
  { checkRoot, contextItem }: ReturnType<typeof contextAccess>,
) {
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
        throw new ContextStoreError(
          400,
          "Context moves require regular files and folders.",
        );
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
    moveItem(
      name: string,
      folder: string,
      kind: "document" | "folder",
      approval?: string,
    ) {
      async function prepare() {
        const source = await contextItem(name, kind);
        const parent = folder ? await contextItem(folder, "folder") : root;
        if (
          parent === dirname(source) ||
          (kind === "folder" &&
            (parent === source || parent.startsWith(source + sep)))
        )
          throw new ContextStoreError(
            400,
            "Choose a different Context folder outside the source.",
          );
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
        return {
          source,
          target,
          path,
          affected,
          token: makeRevision(JSON.stringify([name, path, revisions])),
        };
      }
      return mutate(async () => {
        const plan = await prepare();
        if (approval === undefined)
          return {
            path: plan.path,
            affected: plan.affected,
            token: plan.token,
          };
        if (approval !== plan.token)
          throw new ContextStoreError(
            412,
            "Context contents changed. Review the move again.",
          );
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
  };
}
