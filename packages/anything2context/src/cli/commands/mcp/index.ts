import { resolveContextHome } from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runMcp: CommandHandler = async (args, { version }) => {
  if (
    args.dir !== undefined ||
    args.global ||
    args.projectOnly ||
    args.includeEnhancementHistory ||
    args.profile !== undefined
  )
    throw new Error(
      "a2c mcp uses the selected home registry. Project, scope, and profile flags are unsupported.",
    );
  const { runMcpStdio } = await import("@anything2context/mcp");
  await runMcpStdio(resolveContextHome(args.home), version);
  return 0;
};
