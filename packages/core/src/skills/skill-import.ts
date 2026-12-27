export type SkillImportResolution = "overwrite" | "duplicate";

export interface SkillImportConflict {
  name: string;
  existingPaths: string[];
  duplicatePath: string;
  replacement?: {
    path: string;
    manifestDiff: string;
    files: { path: string; status: "added" | "changed" | "removed" }[];
  };
  overwriteBlocked?: string;
}

export type SkillImportResult =
  { imported: string[] } | { conflicts: SkillImportConflict[]; token: string };
