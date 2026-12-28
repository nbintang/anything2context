import { readApplicationFile } from "@/filesystem/application-file";
import { ContextStoreError } from "@/filesystem/errors";
import { findMarkdownFiles } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { parseConfiguration } from "@anything2context/core";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export async function globalSkillDirectory(home: string) {
  const file = await readApplicationFile(home, join(home, "config.toml"));
  const config = parseConfiguration(file.source, file.format);
  const source = config.settings.skill_source;
  if (source !== undefined) {
    if (
      typeof source !== "string" ||
      !isAbsolute(source) ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(source))
    )
      throw new ContextStoreError(
        422,
        "Global skill_source must be an absolute local path.",
      );
    const folder = await safePath(source);
    if (
      folder === resolve(home) ||
      (relative(home, folder).split(sep)[0] !== ".." &&
        !isAbsolute(relative(home, folder)))
    )
      throw new ContextStoreError(
        422,
        "Choose a global skill source outside the Anything2Context home.",
      );
    return folder;
  }
  const legacy = await safePath(home, join(home, "skills"));
  return (await exists(legacy)) ? legacy : undefined;
}

export function globalSkillManifests(folder: string) {
  return findMarkdownFiles(folder, /^SKILL\.md$/);
}
