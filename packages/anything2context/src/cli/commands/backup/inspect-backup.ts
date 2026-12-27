import { inspectBackup, maxBackupUploadBytes } from "@anything2context/storage";
import { readBounded } from "@/cli/commands/backup/read-bounded";
import { writeJson, type Io } from "@/cli/shared/io";
import { withSpinner } from "@/cli/shared/spinner";

export async function readBackup(path: string) {
  return withSpinner("Reading backup ZIP…", async () => {
    const zip = await readBounded(path, maxBackupUploadBytes);
    const { manifest, legacy } = inspectBackup(zip);
    return { zip, manifest, legacy };
  });
}

export async function showBackupInspection(
  path: string,
  io: Io,
): Promise<number> {
  const { manifest, legacy } = await readBackup(path);
  writeJson(io, { manifest, legacy });
  return 0;
}
