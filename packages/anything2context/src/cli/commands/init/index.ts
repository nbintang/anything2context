import { join, resolve } from "node:path";
import {
  initialize,
  findRegisteredProject,
  recordWorkspaceActivity,
  projectContextHome,
  registerProject,
  resolveContextHome,
} from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runInit: CommandHandler = async (options, { io }) => {
  const home = resolveContextHome(options.home);
  const root = options.global
    ? home
    : projectContextHome(resolve(options.dir ?? process.cwd()));
  const created = await initialize(root, options.global ? "global" : "project");
  if (!options.global) {
    const path = await registerProject(
      home,
      resolve(options.dir ?? process.cwd()),
    );
    if (created.includes(join(root, "config.toml"))) {
      const project = await findRegisteredProject(home, { path });
      if (project)
        await recordWorkspaceActivity(home, "project-initialized", project);
    }
  }
  io.stdout(
    created.length
      ? `Dibuat:\n${created.join("\n")}\n`
      : "Sudah ada — tidak menimpa.\n",
  );
  return 0;
};

export const runSetup: CommandHandler = (args, context) =>
  runInit({ ...args, global: true }, context);
