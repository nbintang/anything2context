import {
  registeredProjects,
  registerProject,
  resolveContextHome,
} from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runProjects: CommandHandler = async (args, { io }) => {
  const home = resolveContextHome(args.home);
  if (args.dir) await registerProject(home, args.dir);
  io.stdout(JSON.stringify(await registeredProjects(home), null, 2) + "\n");
  return 0;
};
