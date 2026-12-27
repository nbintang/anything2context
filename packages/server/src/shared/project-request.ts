import { ContextStoreError } from "@anything2context/storage";
import { resolveProject, type ProjectSelection } from "@/services/projects";
import { type Context } from "hono";

export function projectRequest(contextHome: string) {
  function projectSelection(c: Context) {
    return resolveProject(contextHome, readProjectSelection(c));
  }
  async function selection(c: Context) {
    return (await projectSelection(c))?.path;
  }
  async function selectedRecord(c: Context) {
    const project = await projectSelection(c);
    if (!project || !c.req.query("projectId"))
      throw new ContextStoreError(400, "Select a registered project.");
    return project;
  }

  async function selectedProject(c: Context) {
    return (await selectedRecord(c)).path;
  }

  return { projectSelection, selection, selectedRecord, selectedProject };
}
export type ProjectRequest = ReturnType<typeof projectRequest>;

export function readProjectSelection(c: Context): ProjectSelection {
  return { id: c.req.query("projectId"), path: c.req.query("project") };
}
