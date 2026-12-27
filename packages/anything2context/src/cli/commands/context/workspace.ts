import { loadWorkspace } from "@anything2context/storage";
import type { CommandOptions } from "@/cli/shared/command-types";
import { withSpinner } from "@/cli/shared/spinner";

export async function loadContextWorkspace(args: CommandOptions) {
  const workspace = await withSpinner("Resolving project context…", () =>
    loadWorkspace(args),
  );
  if (!args.global && !workspace.project)
    throw new Error(
      "Context now requires a project. Select a project with --dir.",
    );
  return workspace;
}
