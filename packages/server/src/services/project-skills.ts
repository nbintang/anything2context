import { basename } from "node:path";
import { setSkillActivation } from "@anything2context/core";
import {
  applyProjectSkills,
  changeManagedSkillActivation,
  copyManagedSkill,
  importSkillArchive,
  recordWorkspaceActivity,
  type createSettingsStore,
} from "@anything2context/storage";
import type { ProjectRecord } from "@/services/projects";

export function createProjectSkillService(
  contextHome: string,
  settings: ReturnType<typeof createSettingsStore>,
) {
  async function recordImport(project: ProjectRecord, paths: string[]) {
    await recordWorkspaceActivity(
      contextHome,
      "skill-imported",
      project,
      paths.map((path) => basename(path)),
    );
  }

  async function importArchive(
    project: ProjectRecord,
    archive: Uint8Array,
    review?: Parameters<typeof importSkillArchive>[2],
  ) {
    const result = await importSkillArchive(project.path, archive, review);
    if (!("conflicts" in result)) await recordImport(project, result.imported);
    return result;
  }

  async function copy(project: ProjectRecord, path: string, name: string) {
    const result = await copyManagedSkill(project.path, path, name);
    await recordImport(project, [result.path]);
    return result;
  }

  async function activate(
    project: ProjectRecord,
    path: string,
    enabled: boolean,
  ) {
    const changed = await changeManagedSkillActivation(
      project.path,
      path,
      enabled,
      (name, before) =>
        settings.putRaw(
          project.path,
          false,
          setSkillActivation(before, name, enabled),
          before,
        ),
    );
    if (changed)
      await recordWorkspaceActivity(
        contextHome,
        enabled ? "skill-activated" : "skill-deactivated",
        project,
        [changed],
      );
  }

  async function consolidate(
    project: ProjectRecord,
    input: unknown,
    token: string,
  ): ReturnType<typeof applyProjectSkills> {
    const result = await applyProjectSkills(project.path, input, token);
    await recordImport(
      project,
      result.copies.map((copy) => copy.destination),
    );
    return result;
  }

  return { importArchive, copy, activate, consolidate };
}
export type ProjectSkillService = ReturnType<typeof createProjectSkillService>;
