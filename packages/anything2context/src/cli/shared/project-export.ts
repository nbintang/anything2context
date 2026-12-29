import {
  createProjectArchive,
  discoverProject,
  projectArchiveName,
  registeredProjects,
  resolveContextHome,
  type ResourceMode,
} from "@anything2context/storage";
import type { Io } from "@/cli/shared/io";
import { writeNewZip } from "@/cli/shared/archive-output";
import { style } from "@/cli/shared/output";
import { withSpinner } from "@/cli/shared/spinner";

interface ExportOptions {
  home?: string;
  dir?: string;
  output?: string;
  mode?: ResourceMode;
  includeInstructions?: boolean;
}

export async function exportProjectZip(
  io: Io,
  options: ExportOptions,
): Promise<number> {
  const home = resolveContextHome(options.home);
  const project = await discoverProject(options.dir, home);
  if (!project)
    throw new Error("Initialize a project before exporting Markdown.");
  const { output, skippedSecrets, skippedSkillPackages } = await withSpinner(
    "Exporting project Markdown…",
    async () => {
      const { zip, skippedSecrets, skippedSkillPackages } =
        await createProjectArchive(project, {
          exclude: [home, ...(await registeredProjects(home))],
          mode: options.mode ?? (options.includeInstructions ? "context" : undefined),
          home,
          includeInstructions: options.includeInstructions,
        });
      const output = await writeNewZip(
        options.output ?? projectArchiveName(project),
        zip,
      );
      return { output, skippedSecrets, skippedSkillPackages };
    },
  );
  io.stdout(style(process.stdout, "success", `Saved ${output}\n`));
  if (skippedSecrets)
    io.stderr(
      style(
        process.stderr,
        "warning",
        `Skipped ${skippedSecrets} Markdown ${skippedSecrets === 1 ? "file" : "files"} with possible secrets.\n`,
      ),
    );
  if (skippedSkillPackages)
    io.stderr(
      style(
        process.stderr,
        "warning",
        `Skipped ${skippedSkillPackages} skill package(s) with possible secrets or excluded resources.\n`,
      ),
    );
  return 0;
}
