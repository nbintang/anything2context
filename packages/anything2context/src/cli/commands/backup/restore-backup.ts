import { applyRestore, recoverRestore } from "@anything2context/storage";
import { readBackup } from "@/cli/commands/backup/inspect-backup";
import {
  readRestoreOptions,
  showRestorePlan,
} from "@/cli/commands/backup/restore-plan";
import type { CommandOptions } from "@/cli/shared/command-types";
import { writeJson, type Io } from "@/cli/shared/io";
import { withSpinner } from "@/cli/shared/spinner";

export async function recoverBackup(
  home: string,
  id: string,
  token: string | undefined,
  io: Io,
): Promise<number> {
  if (id !== token)
    throw new Error("Use a2c restore recover <id> --apply <id>.");
  writeJson(
    io,
    await withSpinner("Recovering restore…", () => recoverRestore(home, id)),
  );
  return 0;
}

export async function restoreBackup(
  home: string,
  path: string | undefined,
  args: CommandOptions,
  io: Io,
): Promise<number> {
  if (!path || (args.apply && args.dryRun))
    throw new Error(
      "Use a2c restore <zip> --plan <json> [--apply <token>] or restore recover <id> --apply <id>.",
    );
  const { zip, manifest } = await readBackup(path);
  const options = await readRestoreOptions(args, manifest);
  const token = args.apply;
  if (!token) return showRestorePlan(home, zip, options, io);
  writeJson(
    io,
    await withSpinner("Restoring backup…", () =>
      applyRestore(home, zip, options, token),
    ),
  );
  return 0;
}
