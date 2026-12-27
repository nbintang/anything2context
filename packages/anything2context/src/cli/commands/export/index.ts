import { exportProjectZip } from "@/cli/shared/project-export";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runExport: CommandHandler = async (args, { io }) => {
  if (args.global || args.projectOnly || args.profile || args.assumeYes)
    throw new Error(
      "Export takes a project, an optional --output, and an optional --include-private flag.",
    );
  return exportProjectZip(io, args);
};
