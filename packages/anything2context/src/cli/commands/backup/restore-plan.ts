import { resolve } from "node:path";
import {
  restoreOptionsSchema,
  type BackupManifest,
  type RestoreOptions,
} from "@anything2context/core";
import { previewRestore } from "@anything2context/storage";
import { readBounded } from "@/cli/commands/backup/read-bounded";
import type { CommandOptions } from "@/cli/shared/command-types";
import { writeJson, type Io } from "@/cli/shared/io";
import { withSpinner } from "@/cli/shared/spinner";

export async function readRestoreOptions(
  args: CommandOptions,
  manifest: BackupManifest,
): Promise<RestoreOptions> {
  let input: unknown = {};
  if (args.plan)
    input = JSON.parse(
      (await readBounded(args.plan, 256 * 1024)).toString("utf8"),
    );
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Restore plan options must be a JSON object.");
  const { mode, destinations, conflicts, includeInstructions } = input as Partial<RestoreOptions>;
  return restoreOptionsSchema.parse({
    mode: args.restoreMode ?? mode ?? "merge",
    destinations:
      args.dir && manifest.projects.length === 1
        ? { ...destinations, [manifest.projects[0]!.id]: resolve(args.dir) }
        : (destinations ?? {}),
    conflicts,
    includeInstructions,
  });
}

export async function showRestorePlan(
  home: string,
  zip: Uint8Array,
  options: RestoreOptions,
  io: Io,
): Promise<number> {
  writeJson(
    io,
    await withSpinner("Preparing restore preview…", () =>
      previewRestore(home, zip, options),
    ),
  );
  return 0;
}
