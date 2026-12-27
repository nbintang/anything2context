import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const builtin = new Map([
  [
    "project-brief.md",
    "# Project brief\n\n## Purpose\n\n## Users\n\n## Build and test\n",
  ],
  [
    "architecture.md",
    "# Architecture\n\n## Components\n\n## Data flow\n\n## Constraints\n",
  ],
  [
    "conventions.md",
    "# Conventions\n\n## Technology stack\n\n## Coding conventions\n\n## Prohibited practices\n\n## Commands\n",
  ],
]);

export async function listProjectTemplates(home: string) {
  const root = await safePath(home, join(home, "templates"));
  const entries = (await exists(root))
    ? await readdir(root, { withFileTypes: true })
    : [];
  return [
    ...new Set([
      ...builtin.keys(),
      ...entries
        .filter((e) => e.isFile() && /^[\w .-]+\.md$/i.test(e.name))
        .map((e) => e.name),
    ]),
  ].sort();
}

export async function readProjectTemplate(home: string, name: string) {
  if (!(await listProjectTemplates(home)).includes(name))
    throw new ContextStoreError(400, "Choose an available context template.");
  const path = await safePath(home, join(home, "templates", name));
  if (!(await exists(path))) return builtin.get(name)!;
  if ((await lstat(path)).size > 512 * 1024)
    throw new ContextStoreError(400, "Template exceeds 512 KiB.");
  return readFile(path, "utf8");
}
