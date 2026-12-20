import { dirname, resolve } from "node:path";
import { open, rm } from "node:fs/promises";
import {
  createProjectArchive,
  discoverProject,
  projectArchiveName,
  registeredProjects,
  resolveContextHome,
  safePath,
  type ResourceMode,
} from "@contextant/storage";
import type { Io } from "./io.js";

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
  const output = resolve(options.output ?? projectArchiveName(project));
  if (!/\.zip$/i.test(output))
    throw new Error("Use a .zip extension for --output.");
  await safePath(dirname(output), output);
  const { zip, skippedSecrets, skippedSkillPackages } = await createProjectArchive(project, {
    exclude: [home, ...(await registeredProjects(home))],
    includePrivate: options.includePrivate,
    mode: options.mode,
  });
  const file = await open(output, "wx", 0o600).catch((error) => {
    if (error.code === "EEXIST")
      throw new Error("ZIP already exists. Choose a new path with --output.");
    throw error;
  });
  try {
    try {
      await file.writeFile(zip);
    } finally {
      await file.close();
    }
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
  io.stdout(`Saved ${output}\n`);
  if (skippedSecrets)
    io.stderr(
      `Skipped ${skippedSecrets} Markdown ${skippedSecrets === 1 ? "file" : "files"} with possible secrets.\n`,
    );
  if (skippedSkillPackages)
    io.stderr(`Skipped ${skippedSkillPackages} skill package(s) with possible secrets or excluded resources.\n`);
  return 0;
}
