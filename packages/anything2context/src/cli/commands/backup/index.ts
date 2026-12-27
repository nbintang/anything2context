import { resolveContextHome } from "@anything2context/storage";
import { createBackup } from "@/cli/commands/backup/create-backup";
import { showBackupInspection } from "@/cli/commands/backup/inspect-backup";
import {
  recoverBackup,
  restoreBackup,
} from "@/cli/commands/backup/restore-backup";
import type { CommandHandler } from "@/cli/shared/command-types";

export const runBackup =
  (type: "project" | "full"): CommandHandler<[selector?: string]> =>
  (args, context, selector) =>
    createBackup(type, selector, resolveContextHome(args.home), args, context);

export const runBackupInspection: CommandHandler<[path: string]> = (
  _args,
  { io },
  path,
) => showBackupInspection(path, io);

export const runRestore: CommandHandler<[path?: string]> = (
  args,
  { io },
  path,
) => restoreBackup(resolveContextHome(args.home), path, args, io);

export const runRestoreRecovery: CommandHandler<[id: string]> = (
  args,
  { io },
  id,
) => recoverBackup(resolveContextHome(args.home), id, args.apply, io);
