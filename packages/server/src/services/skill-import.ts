import { randomUUID } from "node:crypto";
import {
  ContextStoreError,
  applyManagedImport,
  recordWorkspaceActivity,
  archiveSkillCandidates,
  folderSkillCandidates,
  githubSkillCandidates,
  previewManagedImport,
  packageFileResult,
  selectedResource,
  type SkillFileRequest,
  type agentSourceLibrary,
  type registryPackagePreview,
  type ImportDecision,
  type SkillCandidate,
} from "@anything2context/storage";
import type { SkillInventory } from "@/services/skill-inventory";

export type ImportSource =
  | { type: "archive"; archive: Uint8Array }
  | { type: "agent-sources"; ids: string[]; projectId?: string }
  | { type: "registry"; id: string; commit: string }
  | { type: "folder"; path: string }
  | ({ type: "github" } & Parameters<typeof githubSkillCandidates>[0]);

export function createSkillImportService(
  home: string,
  agentSources: ReturnType<typeof agentSourceLibrary>,
  registryPackage: ReturnType<typeof registryPackagePreview>,
  { selectedProjectPaths }: SkillInventory,
) {
  let current:
    | {
        id: string;
        expires: number;
        candidates: SkillCandidate[];
        folder?: string;
        selection?: { ids: string[]; projectId?: string };
      }
    | undefined;
  let importBusy = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function discard() {
    clearTimeout(expiry);
    current = undefined;
  }

  async function preview(readSource: () => Promise<ImportSource>) {
    if (importBusy)
      throw new ContextStoreError(
        412,
        "Wait for the current import operation.",
      );
    importBusy = true;
    discard();
    try {
      let folder: string | undefined;
      let selection: NonNullable<typeof current>["selection"];
      let candidates: SkillCandidate[];
      const source = await readSource();
      switch (source.type) {
        case "archive":
          candidates = archiveSkillCandidates(source.archive);
          break;
        case "agent-sources":
          selection = { ids: source.ids, projectId: source.projectId };
          candidates = await agentSources.candidates(
            source.ids,
            await selectedProjectPaths(source.projectId),
          );
          break;
        case "registry":
          candidates = [
            await registryPackage.take({
              id: source.id,
              commit: source.commit,
            }),
          ];
          break;
        case "folder":
          folder = source.path;
          candidates = await folderSkillCandidates(folder);
          break;
        case "github":
          candidates = await githubSkillCandidates(source);
          break;
      }
      const preview = await previewManagedImport(home, candidates);
      const id = randomUUID();
      current = {
        id,
        expires: Date.now() + 10 * 60_000,
        candidates,
        folder,
        selection,
      };
      expiry = setTimeout(discard, 10 * 60_000);
      expiry.unref();
      if (source.type === "registry") {
        const rows = preview.rows.map(({ validation, ...row }) => ({
          ...row,
          validation: {
            status: validation.status,
            issues: validation.issues,
          },
        }));
        return { rows, token: preview.token, id };
      }
      return { ...preview, id };
    } finally {
      importBusy = false;
    }
  }
  function discardPreview(id?: string) {
    if (current?.id === id) discard();
  }
  async function apply(input: {
    id: string;
    token: string;
    decisions: ImportDecision[];
  }) {
    if (
      importBusy ||
      !current ||
      current.id !== input.id ||
      current.expires <= Date.now()
    )
      throw new ContextStoreError(
        412,
        "Import preview expired. Review the packages again.",
      );
    const session = current;
    discard();
    importBusy = true;
    try {
      const candidates = session.selection
        ? await agentSources.candidates(
            session.selection.ids,
            await selectedProjectPaths(session.selection.projectId),
          )
        : session.folder
          ? await folderSkillCandidates(session.folder)
          : session.candidates;
      const results = await applyManagedImport(
        home,
        candidates,
        input.decisions,
        input.token,
      );
      await recordWorkspaceActivity(
        home,
        "skill-imported",
        undefined,
        results
          .filter((item) => item.status === "completed")
          .map((item) => item.name),
      );
      return results;
    } finally {
      importBusy = false;
    }
  }
  function resource(
    id: string,
    candidateId: string,
    request: SkillFileRequest,
  ) {
    selectedResource(request);
    if (!current || current.id !== id || current.expires <= Date.now())
      throw new ContextStoreError(
        412,
        "Import preview expired. Review the packages again.",
      );
    const candidate = current.candidates.find(
      (entry) => entry.id === candidateId,
    );
    if (!candidate)
      throw new ContextStoreError(404, "Import candidate not found.");
    return packageFileResult(candidate.resources, request);
  }
  return { preview, apply, discardPreview, resource };
}
export type SkillImportService = ReturnType<typeof createSkillImportService>;
