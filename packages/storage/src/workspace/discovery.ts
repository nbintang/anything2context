import { applicationFile } from "@/filesystem/application-file";
import { canonicalLocalPath, exists, safePath } from "@/filesystem/paths";
import {
  projectContextHome,
  resolveContextHome,
} from "@/workspace/context-home";
import { lstat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";

export async function discoverProject(
  start = process.cwd(),
  home = resolveContextHome(),
): Promise<string | undefined> {
  let current = resolve(start);
  while (true) {
    const candidate = projectContextHome(current);
    const globalDirectory =
      !!(await applicationFile(candidate, join(candidate, "projects.toml")))
        .sourcePath ||
      (await exists(join(candidate, "global"))) ||
      !!(await applicationFile(candidate, join(candidate, "registries.toml")))
        .sourcePath;
    if (!globalDirectory && (await exists(candidate))) {
      await safePath(candidate);
      if (!(await lstat(candidate)).isDirectory())
        throw new Error("Project .a2c must be a directory");
      const root = await canonicalLocalPath(current);
      const shared = await canonicalLocalPath(home);
      if (relative(shared, join(root, basename(candidate))) !== "") return root;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
