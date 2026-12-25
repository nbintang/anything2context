import {
  createProjectArchive,
  discoverProject,
  projectArchiveName,
  registeredProjects,
  resolveContextHome,
  type ResourceMode,
} from "@anything2context/storage";
import type { Io } from "./io.js";
import { writeNewZip } from "./backup.js";

export interface ExportOptions {
  home?: string;
  dir?: string;
  output?: string;
  includePrivate?: boolean;
  mode?: ResourceMode;
}

export async function runExport(
  io: Io,
  options: ExportOptions = {},
): Promise<number> {
  const home = resolveContextHome(options.home);
  const project = await discoverProject(options.dir, home);
  if (!project)
    throw new Error("Initialize a project before exporting Markdown.");
  const { zip, skippedSecrets, skippedSkillPackages } = await createProjectArchive(project, {
    exclude: [home, ...(await registeredProjects(home))],
    includePrivate: options.includePrivate,
    mode: options.mode,
  });
  const output = await writeNewZip(options.output ?? projectArchiveName(project), zip);
  io.stdout(`Saved ${output}\n`);
  if (skippedSecrets)
    io.stderr(
      `Skipped ${skippedSecrets} Markdown ${skippedSecrets === 1 ? "file" : "files"} with possible secrets.\n`,
    );
  if (skippedSkillPackages)
    io.stderr(`Skipped ${skippedSkillPackages} skill package(s) with possible secrets or excluded resources.\n`);
  return 0;
}
