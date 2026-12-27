import { exists, safePath } from "@/filesystem/paths";
import { stale } from "@/skills/package-resources";
import { policyPath } from "@/skills/project/discovery";
import { projectContextHome } from "@/workspace/context-home";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function configSource(project: string) {
  const path = await safePath(
    project,
    join(projectContextHome(project), "config.yaml"),
  );
  return (await exists(path)) ? await readFile(path, "utf8") : undefined;
}

export async function withManagerLock<T>(
  project: string,
  run: () => Promise<T>,
) {
  const lock = await safePath(project, policyPath(project) + ".lock");
  await writeFile(lock, "", { flag: "wx" }).catch((error) => {
    if (error.code === "EEXIST") throw stale();
    throw error;
  });
  try {
    return await run();
  } finally {
    await unlink(lock);
  }
}
