import { writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface AiEvent {
  requestId: string;
  projectId: string;
  provider: string;
  model: string;
  mode: "selection" | "document";
  timestamp: number;
  usage?: { input: number; output: number };
  costEstimated?: boolean;
  errorCategory?:
    | "provider"
    | "credentials"
    | "rate-limit"
    | "invalid-response"
    | "transport"
    | "timeout"
    | "cancelled"
    | "stale";
  status:
    | "running"
    | "review"
    | "failed"
    | "cancelled"
    | "timeout"
    | "stale"
    | "applied";
}

interface History {
  schema_version: 1;
  enabled: boolean;
  entries: AiEvent[];
}

const writes = new Map<string, Promise<unknown>>();

export async function aiHistory(
  home: string,
  projectId: string,
  action?:
    { event: AiEvent } | { enabled: boolean } | { remove: string | null },
) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId))
    throw new Error("Invalid project ID");
  const path = await safePath(
    home,
    join(home, "ai-history-" + projectId + ".json"),
  );
  const operation = (writes.get(path) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const data: History = (await exists(path))
        ? JSON.parse(await readFile(path, "utf8"))
        : { schema_version: 1, enabled: true, entries: [] };
      if (
        data.schema_version !== 1 ||
        !Array.isArray(data.entries) ||
        typeof data.enabled !== "boolean"
      )
        throw new Error("Invalid AI history");
      const count = data.entries.length;
      data.entries = data.entries.filter(
        (row) => row.timestamp > Date.now() - 30 * 86400000,
      );
      if (action && "enabled" in action) data.enabled = action.enabled;
      if (action && "remove" in action)
        data.entries = data.entries.filter(
          (row) => action.remove !== null && row.requestId !== action.remove,
        );
      if (action && "event" in action && data.enabled) {
        data.entries = data.entries.filter(
          (row) => row.requestId !== action.event.requestId,
        );
        data.entries.push(action.event);
      }
      data.entries = data.entries.slice(-500);
      if (action || data.entries.length !== count)
        await writeFileAtomic(path, JSON.stringify(data), 0o600);
      return data;
    });
  writes.set(path, operation);
  try {
    return await operation;
  } finally {
    if (writes.get(path) === operation) writes.delete(path);
  }
}
