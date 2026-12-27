import { loadWorkspace } from "@anything2context/storage";
import { writeJson } from "@/cli/shared/io";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runStatus: CommandHandler = async (args, { io }) => {
  writeJson(io, await loadWorkspace(args));
  return 0;
};
