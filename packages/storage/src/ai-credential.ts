import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "./files.js";
import { safePath } from "./workspace.js";

interface Credential {
  schema_version: 1;
  provider: string;
  endpoint: string;
  apiKey: string;
  revision: string;
}

export function validAiKey(value: unknown): value is string {
  return typeof value === "string" && /^[!-~]{1,4096}$/.test(value);
}

export async function projectAiCredential(
  home: string,
  projectId: string,
  change?: { provider: string; endpoint: string; apiKey: string } | "remove",
): Promise<Credential | undefined> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId))
    throw new Error("Invalid project ID");
  const path = await safePath(
    home,
    join(home, "private", `ai-${projectId}.json`),
  );
  if (change === "remove") {
    await rm(path, { force: true });
  } else if (change) {
    if (!validAiKey(change.apiKey)) throw new Error("Invalid API key");
    const value: Credential = {
      schema_version: 1,
      ...change,
      revision: randomUUID(),
    };
    await writeFileAtomic(path, JSON.stringify(value), 0o600);
  } else {
    const source = await readFile(path, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (source === undefined) return undefined;
    const value = JSON.parse(source) as Partial<Credential> | null;
    if (
      !value ||
      value.schema_version !== 1 ||
      !validAiKey(value.apiKey) ||
      typeof value.provider !== "string" ||
      typeof value.endpoint !== "string" ||
      typeof value.revision !== "string"
    )
      throw new Error("Invalid project API key store");
    return value as Credential;
  }
}
