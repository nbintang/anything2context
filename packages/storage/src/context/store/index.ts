import { contextAccess } from "@/context/store/access";
import { contextMutations } from "@/context/store/mutations";
import { contextQueries } from "@/context/store/queries";
import { contextTree } from "@/context/store/tree-operations";
import { withFileLock } from "@/projects/registry/lock";
import { contextBatch } from "@/context/store/batch";
import { resolveContextHome } from "@/workspace/context-home";

export function createContextStore(home?: string) {
  const root = resolveContextHome(home);
  let lastWrite: Promise<unknown> = Promise.resolve();
  function mutate<T>(change: () => Promise<T>) {
    const operation = lastWrite.then(async () => {
      await access.checkRoot();
      return withFileLock(root, "context.lock", change, true);
    });
    lastWrite = operation.catch(() => undefined);
    return operation;
  }
  const access = contextAccess(root);
  const queries = contextQueries(root, access);
  const { create, duplicate, write } = contextMutations(
    root,
    mutate,
    access,
    queries,
  );
  const { createFolder, renameItem, moveItem, moveToTrash } = contextTree(
    root,
    mutate,
    access,
  );
  return {
    createFolder,
    create,
    duplicate,
    ...queries,
    renameItem,
    moveItem,
    moveToTrash,
    write,
    ...contextBatch(root, mutate, queries),
  };
}
