import { projectContextSources } from "@/context/sources";
import { safePath } from "@/filesystem/paths";
import { serializeYaml } from "@anything2context/core";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function initialize(
  home: string,
  scope: "global" | "project",
  options: {
    inheritGlobal?: boolean;
    body?: string;
    defaultContext?: boolean;
  } = {},
) {
  await safePath(home);
  const created: string[] = [];
  await mkdir(home, { recursive: true });
  if (scope === "global")
    for (const folder of ["templates", "cache"])
      await mkdir(await safePath(home, join(home, folder)), {
        recursive: true,
      });
  const files: Record<string, string> = {
    "config.yaml": serializeYaml({
      schema_version: 1,
      inherit_global: options.inheritGlobal ?? true,
      settings: {},
      skills: {},
    }),
    ".gitignore":
      "cache/\nprivate/\ncredentials*\n*.local.yaml\n*.bak\n*.lock\n",
  };
  const sources = await projectContextSources(home);
  if (
    scope === "project" &&
    options.defaultContext !== false &&
    !sources.canonical.length &&
    !sources.legacy.length
  )
    files["project.md"] =
      `---\nid: project-context\ntype: context\nscope: project\nvisibility: shared\nschema_version: 1\nupdated_at: ${new Date().toISOString().slice(0, 10)}\n---\n${options.body ?? "\n# Project Context\n\nDescribe project instructions here.\n"}`;
  if (scope === "global") {
    files["registries.yaml"] = serializeYaml({
      schema_version: 1,
      registries: [],
    });
    files["projects.yaml"] = serializeYaml({ schema_version: 2, projects: [] });
  }
  for (const [name, source] of Object.entries(files)) {
    const path = await safePath(home, join(home, name));
    try {
      await writeFile(path, source, { flag: "wx", mode: 0o600 });
      created.push(path);
    } catch (e) {
      if (!(e && typeof e === "object" && "code" in e && e.code === "EEXIST"))
        throw e;
    }
  }
  return created;
}
