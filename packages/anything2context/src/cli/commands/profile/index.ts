import { contextProfiles } from "@anything2context/core";
import {
  loadWorkspace,
  resolveContextHome,
  setProjectProfile,
} from "@anything2context/storage";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runProfile: CommandHandler<[name?: string]> = async (
  args,
  { io },
  name,
) => {
  if (name)
    await setProjectProfile(args.dir, resolveContextHome(args.home), name);
  const workspace = await loadWorkspace(args);
  io.stdout(
    JSON.stringify({ active: workspace.profile, profiles: contextProfiles }) +
      "\n",
  );
  return 0;
};
