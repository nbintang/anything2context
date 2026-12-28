import {
  decodeMarkdown,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  type Resource,
  digest,
  encodeSkillText,
  invalid,
  readPackageResources,
  restrictedResource,
  textResource,
} from "@/skills/package-resources";
import { settings, skillLocation } from "@/skills/project/discovery";
import {
  parseSkill,
  serializeYaml,
  setSkillProperty,
  skillNamePattern as skillName,
} from "@anything2context/core";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface Package {
  path: string;
  source: string;
  skill: ReturnType<typeof parseSkill>;
  files: Resource[];
  directories: string[];
  hash: string;
}

export class SkillManifestError extends ContextStoreError {
  constructor(message: string) {
    super(422, message);
  }
}

export async function readPackage(
  project: string,
  source: string,
  path: string,
  budget: { bytes: number; files: number },
) {
  const { files, directories } = await readPackageResources(
    project,
    path,
    budget,
  );
  const markdown = files.find((file) => file.path === "SKILL.md");
  const manifest = textResource(markdown);
  if (manifest === undefined)
    throw new SkillManifestError(
      `Missing, oversized, or unreadable SKILL.md: ${path}`,
    );
  const skill = (() => {
    try {
      return parseSkill(manifest, join(project, path, "SKILL.md"), "project");
    } catch (error) {
      throw new SkillManifestError((error as Error).message);
    }
  })();
  if (
    isUnsafeArchiveSegment(skill.name) ||
    isExcludedArchiveSegment(skill.name)
  )
    throw new SkillManifestError(
      `Skill identity has no safe destination: ${path}`,
    );
  const hash = digest(
    JSON.stringify([
      directories,
      files.map((file) => [file.path, digest(file.bytes), file.mode & 0o111]),
    ]),
  );
  return { path, source, skill, files, directories, hash } satisfies Package;
}

export function manifestIssue(path: string, name: string, text: string) {
  try {
    const { name: identity } = parseSkill(text, path + "/SKILL.md", "project");
    if (
      identity !== name ||
      isUnsafeArchiveSegment(identity) ||
      isExcludedArchiveSegment(identity)
    )
      return `SKILL.md name must match the package directory (${name}).`;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid SKILL.md.";
  }
}

export async function inspectSkill(
  project: string,
  path: string,
  preview?: Parameters<typeof readPackageResources>[4],
) {
  const state = await settings(project);
  const { source, name } = skillLocation(path, state);
  const folder = await safePath(project, join(project, path)).catch(() => {
    throw invalid("The package path contains a symbolic link or junction.");
  });
  if (!(await exists(folder)))
    throw new ContextStoreError(404, "Skill package is missing.");
  if (!(await readdir(dirname(folder))).includes(name))
    throw new ContextStoreError(
      404,
      "Skill package not found with that spelling.",
    );
  const { files, directories } = await readPackageResources(
    project,
    path,
    {
      files: 0,
      bytes: 0,
    },
    undefined,
    preview,
  ).catch((error: unknown) => {
    if (error instanceof ContextStoreError) throw error;
    throw invalid(
      "Could not open the package resources. Check permissions and remove symbolic links or junctions.",
    );
  });
  return { state, source, name, folder, files, directories };
}

export function checkResources(item: Package) {
  if (item.files.some(restrictedResource))
    throw invalid(
      `Possible secret or excluded resource in skill: ${item.path}`,
    );
}

export function renameSkillManifest(item: Package, name: string): Package {
  if (!skillName.test(name) || isUnsafeArchiveSegment(name))
    throw invalid(`Invalid skill identity: ${name}`);
  const files = item.files.map((file) => {
    if (file.path !== "SKILL.md") return file;
    const source = decodeMarkdown(file.bytes);
    return {
      ...file,
      bytes: encodeSkillText(setSkillProperty(source, "name", name), file),
    };
  });
  const markdown = files.find((file) => file.path === "SKILL.md")!;
  const skill = parseSkill(
    decodeMarkdown(markdown.bytes),
    item.skill.source,
    "project",
  );
  return { ...item, files, skill };
}

export function renamePackage(item: Package, name: string): Package {
  const previous = item.skill.name;
  const copy = renameSkillManifest(item, name);
  // A new identity must not strand references to the old package directory.
  const reference = new RegExp(
    `(?:^|[^a-z0-9-])${previous}(?:$|[^a-z0-9-])`,
    "i",
  );
  if (
    copy.files.some(
      (file) =>
        reference.test(file.path) ||
        reference.test(
          file.path === "SKILL.md"
            ? item.skill.body + serializeYaml({ ...item.skill.metadata, name })
            : file.bytes.toString("utf8"),
        ),
    )
  )
    throw invalid(
      `Review references to ${previous} in ${item.path} before renaming.`,
    );
  return copy;
}

export async function writePackage(
  project: string,
  destination: string,
  item: Pick<Package, "files" | "directories">,
) {
  const path = await safePath(project, join(project, destination));
  await mkdir(path);
  try {
    for (const directory of item.directories)
      await mkdir(await safePath(path, join(path, directory)));
    // Publish the manifest after copying its resources.
    const files = item.files.filter((file) => file.path !== "SKILL.md");
    files.push(item.files.find((file) => file.path === "SKILL.md")!);
    for (const file of files)
      await writeFile(await safePath(path, join(path, file.path)), file.bytes, {
        flag: "wx",
        mode: file.mode,
      });
  } catch (error) {
    // Keep any partial files visible for inspection instead of removing external changes.
    throw new Error(
      `Partial skill copy at ${destination}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
