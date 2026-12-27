import {
  buildHandoff,
  discoverProject,
  resolveContextHome,
} from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runHandoff: CommandHandler = async (args, { io }) => {
  const root = await discoverProject(args.dir, resolveContextHome(args.home));
  if (!root) throw new Error("Initialize a project before handoff.");
  io.stdout(await buildHandoff(root, args.objective, args.summary));
  return 0;
};
