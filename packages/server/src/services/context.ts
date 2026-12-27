import {
  ContextStoreError,
  projectContextHome,
  createContextStore,
  recordWorkspaceActivity,
  safePath,
} from "@anything2context/storage";
import { basename } from "node:path";
import { preview } from "@/services/diff";
import type { ProjectRecord } from "@/services/projects";

type Project = ProjectRecord | undefined;
type ContextItem = "document" | "folder";
export function createContextService(contextHome: string) {
  const stores = new Map<string, ReturnType<typeof createContextStore>>();
  async function contextTarget(project: Project) {
    if (!project)
      throw new ContextStoreError(400, "Select a project to access Context.");
    const root = projectContextHome(project.path);
    await safePath(root);
    if (!stores.has(root)) stores.set(root, createContextStore(root));
    return { project, store: stores.get(root)! };
  }
  async function getStore(project: Project) {
    return (await contextTarget(project)).store;
  }
  async function recordContextWrite(
    project: Project,
    path: string,
    revision: string,
    body: string,
  ) {
    const target = await contextTarget(project);
    const saved = await target.store.write(path, revision, body);
    if (saved !== revision)
      await recordWorkspaceActivity(
        contextHome,
        "context-updated",
        target.project,
        [basename(path)],
      );
    return saved;
  }

  async function create(project: Project, id: string, folder?: string) {
    const target = await contextTarget(project);
    const path = await target.store.create(id, folder);
    await recordWorkspaceActivity(
      contextHome,
      "context-created",
      target.project,
      [basename(path)],
    );
    return path;
  }

  async function duplicate(project: Project, path?: string) {
    const target = await contextTarget(project);
    const copy = await target.store.duplicate(requireContextPath(path));
    await recordWorkspaceActivity(
      contextHome,
      "context-created",
      target.project,
      [basename(copy)],
    );
    return copy;
  }

  async function trash(project: Project, path?: string) {
    const target = await contextTarget(project);
    const source = requireContextPath(path);
    const result = await target.store.moveToTrash(source, "document");
    await recordWorkspaceActivity(
      contextHome,
      "context-deleted",
      target.project,
      [basename(source)],
    );
    return result;
  }

  async function rename(
    project: Project,
    path: string | undefined,
    name: string,
    kind: ContextItem,
  ) {
    const target = await contextTarget(project);
    const before = requireContextPath(path);
    const renamed = await target.store.renameItem(before, name, kind);
    if (kind === "document" && before !== renamed)
      await recordWorkspaceActivity(
        contextHome,
        "context-updated",
        target.project,
        [basename(renamed)],
      );
    return renamed;
  }

  async function move(
    project: Project,
    path: string | undefined,
    folder: string,
    kind: ContextItem,
    token?: string,
  ) {
    const target = await contextTarget(project);
    const result = await target.store.moveItem(
      requireContextPath(path),
      folder,
      kind,
      token,
    );
    if (token !== undefined && kind === "document")
      await recordWorkspaceActivity(
        contextHome,
        "context-updated",
        target.project,
        [basename(result.path)],
      );
    return result;
  }

  async function review(
    project: Project,
    path: string,
    revision: string,
    body: string,
  ) {
    const current = await (await getStore(project)).readVersion(path, revision);
    return preview(current.body, body);
  }

  return {
    getStore,
    recordContextWrite,
    create,
    duplicate,
    trash,
    rename,
    move,
    review,
  };
}
export type ContextService = ReturnType<typeof createContextService>;

export function requireContextPath(path?: string): string {
  if (!path) throw new ContextStoreError(400, "Parameter path diperlukan.");
  return path;
}
