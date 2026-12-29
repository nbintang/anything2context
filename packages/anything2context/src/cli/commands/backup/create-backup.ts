import {
  backupName,
  collectBackup,
  discoverProject,
  projectRecords,
} from "@anything2context/storage";
import { writeNewZip } from "@/cli/shared/archive-output";
import type {
  CommandContext,
  CommandOptions,
} from "@/cli/shared/command-types";
import { writeJson } from "@/cli/shared/io";
import { style } from "@/cli/shared/output";
import { withSpinner } from "@/cli/shared/spinner";

export async function createBackup(
  type: "project" | "full",
  selector: string | undefined,
  home: string,
  args: CommandOptions,
  { io, version }: CommandContext,
): Promise<number> {
  let project: string | undefined;
  if (type === "project") {
    const rows = await projectRecords(home);
    const current = selector
      ? undefined
      : await discoverProject(args.dir, home);
    const matches = selector
      ? rows.filter((row) => row.id === selector || row.name === selector)
      : rows.filter((row) => row.path === current);
    if (matches.length !== 1)
      throw new Error("Select one registered project by ID or unique name.");
    project = matches[0]!.id;
  }
  const result = await withSpinner("Collecting backup…", () =>
    collectBackup(
      home,
      {
        type,
        project,
        includeEnhancementHistory: args.includeEnhancementHistory,
        includeDependencies: args.includeDependencies,
        includeInstructions: args.includeInstructions,
        allowPartial: args.allowPartial,
      },
      version,
    ),
  );
  writeJson(io, result.manifest);
  if (!result.canDownload) {
    io.stderr(
      "Backup contains unavailable projects. Review the manifest. Use --allow-partial to proceed with a partial full backup.\n",
    );
    return 1;
  }
  if (args.dryRun) return 0;
  if (args.includeEnhancementHistory)
    io.stderr(
      style(
        process.stderr,
        "warning",
        "The ZIP can contain AI enhancement history and is not encrypted.\n",
      ),
    );
  const path = await withSpinner("Writing backup ZIP…", async () =>
    writeNewZip(
      args.output ?? (project ? project + ".a2c.zip" : backupName),
      result.archive(),
    ),
  );
  io.stderr(style(process.stderr, "success", "Saved " + path + "\n"));
  return 0;
}
