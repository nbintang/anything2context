import {
  legacyYamlPath,
  readApplicationFile,
} from "@/filesystem/application-file";
import { safePath } from "@/filesystem/paths";
import { stale } from "@/skills/package-resources";
import { policyPath } from "@/skills/project/discovery";
import { projectContextHome } from "@/workspace/context-home";
import { unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function configSource(project: string) {
  return readApplicationFile(
    project,
    join(projectContextHome(project), "config.toml"),
  );
}

export async function withManagerLock<T>(
  project: string,
  run: () => Promise<T>,
) {
  const lock = await safePath(
    project,
    legacyYamlPath(policyPath(project)) + ".lock",
  );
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
