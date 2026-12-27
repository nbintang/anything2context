import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import { projectContextHome } from "@/workspace/context-home";
import { discoverProject } from "@/workspace/discovery";
import { parseProfile, serializeYaml } from "@anything2context/core";
import { join } from "node:path";

export async function setProjectProfile(
  dir: string | undefined,
  home: string,
  value: string,
) {
  const profile = parseProfile(value);
  const root = await discoverProject(dir, home);
  if (!root) throw new Error("No initialized project found");
  const path = await safePath(
    root,
    join(projectContextHome(root), "profile.local.yaml"),
  );
  await writeFileAtomic(
    path,
    serializeYaml({ schema_version: 1, profile }),
    0o600,
  );
}
