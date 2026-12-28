import { applicationFile } from "@/filesystem/application-file";
import { projectContextSources } from "@/context/sources";
import { safePath } from "@/filesystem/paths";
import { serializeToml } from "@anything2context/core";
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
    "config.toml": serializeToml({
      schema_version: 1,
      inherit_global: options.inheritGlobal ?? true,
      settings: {},
      skills: {},
    }),
    ".gitignore":
      "cache/\nprivate/\ncredentials*\n*.local.toml\n*.local.yaml\n*.bak\n*.lock\n",
  };
  const sources = await projectContextSources(home);
  if (
    scope === "project" &&
    options.defaultContext !== false &&
    !sources.canonical.length &&
    !sources.legacy.length
  )
    files["project.md"] =
      `---\nid: project-context\ntype: context\nscope: project\nschema_version: 2\nupdated_at: ${new Date().toISOString().slice(0, 10)}\n---\n${options.body ?? "\n# Project Context\n\nDescribe project instructions here.\n"}`;
  if (scope === "global") {
    files["registries.toml"] = serializeToml({
      schema_version: 1,
      registries: [],
    });
    files["projects.toml"] = serializeToml({ schema_version: 2, projects: [] });
  }
  for (const [name, source] of Object.entries(files)) {
    const destination = join(home, name);
    const path = await safePath(home, destination);
    if (
      name.endsWith(".toml") &&
      (await applicationFile(home, path)).sourcePath
    )
      continue;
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
