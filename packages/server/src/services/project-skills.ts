import { createHash } from "node:crypto";
import { basename } from "node:path";
import {
  configurationHasSecrets,
  setSkillActivation,
} from "@anything2context/core";
import {
  applyProjectSkills,
  changeManagedSkillActivation,
  copyManagedSkill,
  ContextStoreError,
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
    apply: boolean,
    approval?: string,
  ) {
    let review: { before: string; after: string; token: string } | undefined;
    const changed = await changeManagedSkillActivation(
      project.path,
      path,
      enabled,
      async (name, before, format) => {
        if (configurationHasSecrets(before, format))
          throw new ContextStoreError(
            422,
            "Remove possible secrets from configuration.",
          );
        const after = setSkillActivation(before, name, enabled, format);
        if (configurationHasSecrets(after, "toml"))
          throw new ContextStoreError(
            422,
            "Remove possible secrets from configuration.",
          );
        const token = createHash("sha256")
          .update(JSON.stringify([project.id, path, format, before, after]))
          .digest("hex");
        review = { before, after, token };
        if (apply) {
          if (approval !== token)
            throw new ContextStoreError(
              412,
              "Review skill activation before saving.",
            );
          await settings.putRaw(project.path, false, after, before);
        }
      },
    );
    if (apply && changed)
      await recordWorkspaceActivity(
        contextHome,
        enabled ? "skill-activated" : "skill-deactivated",
        project,
        [changed],
      );
    return review;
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
