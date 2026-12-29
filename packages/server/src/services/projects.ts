import { renderContextMarkdown } from "@anything2context/core";
import {
  ContextStoreError,
  writeFileAtomic,
  initialize,
  projectRecords,
  loadWorkspace,
  loadWorkspaceSummary,
  recentWorkspaceActivity,
  findRegisteredProject,
  safePath,
  exists,
} from "@anything2context/storage";
import { dirname, isAbsolute, join } from "node:path";
import { readFile, readdir } from "node:fs/promises";

export type ProjectRecord = NonNullable<
  Awaited<ReturnType<typeof findRegisteredProject>>
>;
export type ProjectSelection = { id?: string; path?: string };
export async function resolveProject(
  contextHome: string,
  { id, path }: ProjectSelection,
) {
  if (!id && !path) return undefined;
  const record = await findRegisteredProject(contextHome, {
    id,
    path,
  });
  if (!record) throw new ContextStoreError(404, "Unknown registered project");
  if (!record.available)
    throw new ContextStoreError(
      404,
      "Registered project is no longer initialized",
    );
  return record;
}

async function activeProjectFile(contextHome: string) {
  return safePath(contextHome, join(contextHome, "ui-state.json"));
}

export async function readActiveProject(contextHome: string) {
  const path = await activeProjectFile(contextHome);
  if (!(await exists(path))) return { project: "" };
  const state = JSON.parse(await readFile(path, "utf8"));
  const records = await projectRecords(contextHome);
  const selected = records.find(
    (record) => record.id === state.projectId && record.available,
  );
  return {
    project: selected?.path ?? "",
    projectId: selected?.id ?? "",
  };
}

export async function setActiveProject(
  contextHome: string,
  data: { project?: unknown; projectId?: unknown },
) {
  const selected = await findRegisteredProject(contextHome, {
    id: typeof data.projectId === "string" ? data.projectId : undefined,
    path:
      data.projectId === undefined && typeof data.project === "string"
        ? data.project
        : undefined,
  });
  if ((data.projectId || data.project) && !selected?.available)
    throw new ContextStoreError(404, "Unknown project.");
  if (!(await exists(contextHome))) await initialize(contextHome, "global");
  await writeFileAtomic(
    await activeProjectFile(contextHome),
    JSON.stringify({ schema_version: 1, projectId: selected?.id ?? null }),
    0o600,
  );
  return {
    project: selected?.path ?? "",
    projectId: selected?.id ?? "",
  };
}

export async function listProjectDirectories(
  contextHome: string,
  input?: string,
) {
  input ||= dirname(contextHome);
  if (
    !isAbsolute(input) ||
    (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(input))
  )
    throw new ContextStoreError(
      400,
      "An absolute local directory is required.",
    );
  const directory = await safePath(input);
  const children = (await readdir(directory, { withFileTypes: true }))
    .filter((child) => child.isDirectory() && !child.name.startsWith("."))
    .map((child) => join(directory, child.name))
    .sort();
  return { directory, parent: dirname(directory), children };
}

export async function workspaceOverview(contextHome: string) {
  const records = await projectRecords(contextHome);
  async function summary(dir?: string) {
    try {
      return await loadWorkspaceSummary(contextHome, dir);
    } catch {
      return null;
    }
  }
  const [activity, global, ...projects] = await Promise.all([
    recentWorkspaceActivity(contextHome).catch(() => null),
    summary(),
    ...records.map(async (record) => ({
      ...record,
      summary: record.available ? await summary(record.path) : null,
    })),
  ]);
  return { global, projects, activity };
}

export async function resolvedContext(
  contextHome: string,
  selection: ProjectSelection,
) {
  try {
    const project = (await resolveProject(contextHome, selection))?.path;
    if (!project)
      throw new ContextStoreError(400, "Select a project to access Context.");
    const workspace = await loadWorkspace({ home: contextHome, dir: project });
    if (workspace.project !== project)
      throw new ContextStoreError(
        404,
        "The selected project is no longer initialized.",
      );
    const deliver = <T extends { frontmatter: Record<string, unknown> }>(document: T) => {
      const { generated_by: _generated, ...frontmatter } = document.frontmatter;
      return { ...document, frontmatter };
    };
    const entry = <T extends { document: { frontmatter: Record<string, unknown> } }>(value: T) =>
      ({ ...value, document: deliver(value.document) });
    return {
      ...workspace,
      layers: workspace.layers.map((layer) => ({ ...layer, entries: layer.entries.map(entry) })),
      resolution: {
        ...workspace.resolution,
        documents: workspace.resolution.documents.map(deliver),
        entries: workspace.resolution.entries.map(entry),
        overridden: workspace.resolution.overridden.map(entry),
      },
      markdown: renderContextMarkdown(workspace.resolution),
    };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      throw new ContextStoreError(
        404,
        "Project Context changed on disk. Refresh to review the current files.",
      );
    throw error;
  }
}
