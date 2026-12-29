import { projectContextSources } from "@/context/sources";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { type ResourceMode } from "@/projects/archive/export";
import {
  maxProjectImportBytes,
  readLegacyProjectArchive,
} from "@/projects/archive/legacy";
import {
  addProject,
  importedProjectsPath,
  registeredProjects,
} from "@/projects/registry/store";
import { recordWorkspaceActivity } from "@/workspace/activity";
import { projectContextHome } from "@/workspace/context-home";
import { initialize } from "@/workspace/initialization";
import { loadLayer } from "@/workspace/loader";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function importProjectArchive(
  home: string,
  name: string,
  archive: Uint8Array,
  mode: ResourceMode = "context",
  includeInstructions = false,
) {
  if (archive.byteLength > maxProjectImportBytes)
    throw new ContextStoreError(413, "The ZIP exceeds 72 MiB.");
  const projectName = name.trim();
  if (
    !projectName ||
    projectName.length > 120 ||
    Array.from(projectName).some((character) => character.charCodeAt(0) < 32)
  )
    throw new ContextStoreError(
      400,
      "Enter a project name between 1 and 120 characters.",
    );

  const { files, directories, modes, skillNames } = readLegacyProjectArchive(
    archive,
    mode,
    includeInstructions,
  );
  const parent = await safePath(home, importedProjectsPath(home));
  await mkdir(parent, { recursive: true });
  const slug = projectName
    .replace(/[^a-z0-9_-]+/gi, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  const project = await mkdtemp(join(parent, `${slug || "project"}-`));
  try {
    for (const name of directories)
      await mkdir(await safePath(project, join(project, name)), {
        recursive: true,
      });
    for (const [name, bytes] of files) {
      const path = await safePath(project, join(project, ...name.split("/")));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, {
        flag: "wx",
        mode: 0o600 | (modes.get(name) ?? 0),
      });
    }
    const contextRoot = projectContextHome(project);
    const { canonical, legacy } = await projectContextSources(contextRoot);
    await initialize(contextRoot, "project", {
      inheritGlobal: false,
      defaultContext: mode !== "instructions" && mode !== "skills" && !canonical.length && !legacy.length,
    });
    try {
      await loadLayer(contextRoot, "project");
    } catch {
      throw new ContextStoreError(
        422,
        "Review the imported context and skill frontmatter before importing again.",
      );
    }
    const record = await addProject(home, { path: project, name: projectName });
    await recordWorkspaceActivity(home, "project-initialized", record);
    await recordWorkspaceActivity(
      home,
      "skill-imported",
      record,
      skillNames ?? [],
    );
    return record;
  } catch (error) {
    const registered = await registeredProjects(home).catch(() => undefined);
    if (registered && !registered.includes(project))
      await rm(await safePath(parent, project), {
        recursive: true,
        force: true,
      });
    throw error;
  }
}
