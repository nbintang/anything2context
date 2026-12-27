import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import { withProjectRegistryLock } from "@/projects/registry/lock";
import {
  type WorkspaceActivity,
  workspaceActivityHistorySchema,
  workspaceActivityLimit,
} from "@anything2context/core";
import { randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

const activityPath = (home: string) =>
  safePath(home, join(home, "private", "workspace-activity.json"));

async function readHistory(path: string): Promise<WorkspaceActivity[]> {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return [];
  if (!info.isFile() || info.size > 32 * 1024)
    throw new Error("Invalid workspace activity file.");
  return workspaceActivityHistorySchema.parse(
    JSON.parse(await readFile(path, "utf8")),
  ).entries;
}

export async function recentWorkspaceActivity(home: string) {
  return readHistory(await activityPath(home));
}

export async function recordWorkspaceActivity(
  home: string,
  kind: WorkspaceActivity["kind"],
  project?: WorkspaceActivity["project"],
  subjects: readonly (string | undefined)[] = [undefined],
) {
  if (!subjects.length) return;
  const timestamp = Date.now();
  try {
    await withProjectRegistryLock(home, async () => {
      const path = await activityPath(home);
      const entries = await readHistory(path);
      const next = subjects
        .slice(-workspaceActivityLimit)
        .reverse()
        .map((subject) => ({
          id: randomUUID(),
          kind,
          timestamp,
          project: project && { id: project.id, name: project.name },
          subject,
        }));
      await writeFileAtomic(
        path,
        JSON.stringify({
          schema_version: 1,
          entries: [...next, ...entries]
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, workspaceActivityLimit),
        }),
        0o600,
      );
    });
  } catch {
    // The caller has already committed the operation.
    console.warn("Could not record workspace activity.");
  }
}
