import { renderContextMarkdown } from "@anything2context/core";
import { loadContextWorkspace } from "@/cli/commands/context/workspace";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runResolve: CommandHandler = async (args, { io }) => {
  const workspace = await loadContextWorkspace(args);
  io.stdout(
    renderContextMarkdown(workspace.resolution) +
      "\n" +
      JSON.stringify(
        {
          entries: workspace.resolution.entries.map(({ source, scope }) => ({
            source,
            scope,
          })),
          diagnostics: workspace.resolution.diagnostics,
          settings: workspace.resolution.settings,
        },
        null,
        2,
      ) +
      "\n",
  );
  return 0;
};
