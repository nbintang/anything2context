import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  ContextStoreError,
  manageProjectSkills,
  projectRecords,
} from "@anything2context/storage";

export function createSkillInventory(home: string) {
  const inventories = new Map<string, Map<string, { id: string }>>();
  function indexInventory<
    T extends { id: string; issues?: unknown; diagnostics?: unknown },
  >(rows: T[]) {
    const snapshot = randomUUID();
    inventories.set(snapshot, new Map(rows.map((row) => [row.id, row])));
    if (inventories.size > 24)
      inventories.delete(inventories.keys().next().value!);
    return rows.map(
      ({ issues: _issues, diagnostics: _diagnostics, ...row }) => ({
        ...row,
        snapshot,
      }),
    );
  }

  async function projectInventory(id?: string) {
    if (!id) return inventoryProjects([]);
    const project = (await projectRecords(home)).find(
      (record) => record.id === id,
    );
    if (!project) throw new ContextStoreError(404, "Unknown project.");
    return inventoryProjects([project]);
  }

  async function allProjectsInventory() {
    return inventoryProjects(await projectRecords(home));
  }

  async function inventoryProjects(
    projects: Awaited<ReturnType<typeof projectRecords>>,
  ) {
    const rows = [];
    const unavailable = [];
    const projectPackages: string[] = [];
    for (const project of projects) {
      if (!project.available) {
        unavailable.push(project.name);
      } else
        try {
          const { skills, invalid } = await manageProjectSkills(project.path);
          const identity = (path: string, source: string) => ({
            id: "project:" + project.id + ":" + path,
            projectId: project.id,
            projectName: project.name,
            projectPath: path,
            origin: { type: "project", source, path },
          });
          for (const skill of skills) {
            projectPackages.push(join(project.path, skill.path));
            rows.push({
              ...identity(skill.path, skill.source),
              name: skill.name,
              description: skill.description,
              tags: skill.tags,
              status: skill.issues.length ? "invalid" : "valid",
              issues: skill.issues.map((message) => ({ message })),
              fileCount: skill.files.length,
              version: skill.version,
              modified:
                skill.modified === undefined
                  ? undefined
                  : new Date(skill.modified).toISOString(),
            });
          }
          for (const skill of invalid) {
            projectPackages.push(join(project.path, skill.path));
            rows.push({
              ...identity(skill.path, skill.source),
              name: skill.path.split("/").at(-1),
              status: "invalid",
              issues: [{ message: skill.error }],
            });
          }
        } catch {
          unavailable.push(project.name);
        }
    }
    return { rows, unavailable, projectPackages };
  }
  async function selectedProjectPaths(id?: string) {
    const { unavailable, projectPackages } = await projectInventory(id);
    if (unavailable.length)
      throw new ContextStoreError(
        422,
        "The active project inventory is unavailable.",
      );
    return projectPackages;
  }
  function page(entries: unknown[]) {
    return entries.map((entry) => {
      if (
        typeof entry !== "object" ||
        entry === null ||
        !("snapshot" in entry) ||
        typeof entry.snapshot !== "string" ||
        !("id" in entry) ||
        typeof entry.id !== "string"
      )
        throw new ContextStoreError(400, "Invalid skill entry.");
      const { id, snapshot } = entry;
      const row = inventories.get(snapshot)?.get(id);
      if (!row)
        throw new ContextStoreError(
          412,
          "The skill inventory expired. Refresh the inventory.",
        );
      return row;
    });
  }
  return {
    index: indexInventory,
    projectInventory,
    allProjectsInventory,
    selectedProjectPaths,
    page,
  };
}
export type SkillInventory = ReturnType<typeof createSkillInventory>;
