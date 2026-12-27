import {
  findRegisteredProject,
  recordWorkspaceActivity,
  validateWorkspace,
} from "@anything2context/storage";
import { loadContextWorkspace } from "@/cli/commands/context/workspace";
import { writeJson } from "@/cli/shared/io";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runLint: CommandHandler = async (args, { io }) => {
  const workspace = await loadContextWorkspace(args);
  validateWorkspace(workspace);
  const project = workspace.project
    ? await findRegisteredProject(workspace.home, {
        path: workspace.project,
      })
    : undefined;
  if (project || !workspace.project)
    await recordWorkspaceActivity(
      workspace.home,
      "validation-completed",
      project,
    );
  writeJson(io, workspace);
  return workspace.resolution.diagnostics.length ? 1 : 0;
};
