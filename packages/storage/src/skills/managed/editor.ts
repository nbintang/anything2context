import { readApplicationFile } from "@/filesystem/application-file";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  packageFileResult,
  selectedResource,
  type SkillFileRequest,
} from "@/skills/file-preview";
import { managedOrganization } from "@/skills/managed/metadata";
import {
  managedDigest,
  managedError,
  managedLock,
  managedPackagePath,
  managedRelative,
  managedRoot,
  managedStale,
} from "@/skills/managed/paths";
import {
  limit,
  skillText,
  validateManagedPackage,
} from "@/skills/managed/validation";
import {
  encodeSkillText,
  readPackageResources,
  resourceRevision,
  skillResourceHasSecret,
} from "@/skills/package-resources";
import { parseConfiguration, parseSkill } from "@anything2context/core";
import { constants } from "node:fs";
import { access, lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function previewMySkillFile(
  home: string,
  name: string,
  request: SkillFileRequest,
) {
  const selected = selectedResource(request);
  const root = await managedRoot(home);
  const folder = await managedPackagePath(root, name);
  const resources = await readPackageResources(
    root,
    name,
    { files: 0, bytes: 0 },
    undefined,
    selected,
  );
  const result = packageFileResult(resources, request);
  const file = result.data.resource?.file;
  if (file && result.data.resource?.preview.kind === "text") {
    file.editable =
      skillText(
        resources.files.find((entry) => entry.path === request.file),
      ) !== undefined &&
      (await access(folder, constants.W_OK).then(
        () => true,
        () => false,
      )) &&
      (await access(join(folder, request.file), constants.W_OK).then(
        () => true,
        () => false,
      ));
  }
  return result;
}

export async function readMySkill(
  home: string,
  name: string,
  path = "SKILL.md",
) {
  const root = await managedRoot(home);
  const folder = await managedPackagePath(root, name);
  managedRelative(path);
  const resources = await readPackageResources(root, name, {
    files: 0,
    bytes: 0,
  });
  const file = resources.files.find((item) => item.path === path);
  if (!file && path !== "SKILL.md")
    throw new ContextStoreError(404, "Package file not found.");
  const text =
    file && !skillResourceHasSecret(file.bytes) ? skillText(file) : undefined;
  const validation = validateManagedPackage(name, resources);
  const canManageFolders = await access(folder, constants.W_OK).then(
    () => true,
    () => false,
  );
  const writable =
    text !== undefined &&
    canManageFolders &&
    (await access(join(folder, path), constants.W_OK).then(
      () => true,
      () => false,
    ));
  return {
    name,
    path: name,
    file: path,
    source: "My Skills",
    absolutePath: join(folder, path),
    resource: packageFileResult(resources, { file: path }).data.resource,
    text,
    revision: file && managedDigest(file.bytes),
    packageRevision: resourceRevision(resources),
    writable,
    canManageFolders,
    active: false,
    canActivate: false,
    issues: validation.issues.map((entry) => entry.message),
    validation,
    files: resources.files.map((item) => item.path),
    openableFiles: resources.files.map((item) => item.path),
    directories: resources.directories,
    metadata: await managedOrganization(home, name),
  };
}

export async function checkManagedReferences(
  home: string,
  name: string,
  version?: unknown,
  editing = false,
) {
  const config = await readApplicationFile(home, join(home, "config.toml"));
  const activation = parseConfiguration(config.source, config.format).skills[
    name
  ];
  if (
    activation?.enabled &&
    (!editing || (activation.version && activation.version !== version))
  )
    throw managedError(
      "Deactivate this skill or preserve its configured version before changing it.",
    );
}

export async function editMySkill(
  home: string,
  name: string,
  path: string,
  text: string,
  revision?: string,
  approval?: string,
) {
  const prepare = async () => {
    const data = await readMySkill(home, name, path);
    if (data.text === undefined || data.revision !== revision)
      throw managedStale();
    if (text.includes("\0") || Buffer.byteLength(text) > limit)
      throw managedError("Use UTF-8 text up to 512 KiB.");
    if (path === "SKILL.md") {
      let skill;
      try {
        skill = parseSkill(text, name, "global");
      } catch (error) {
        throw managedError((error as Error).message);
      }
      if (skill.name !== name)
        throw managedError("Use Rename to change the skill name.");
      await checkManagedReferences(home, name, skill.metadata.version, true);
    }
    if (skillResourceHasSecret(Buffer.from(text)))
      throw managedError("Possible secret in the edited file.");
    return {
      data,
      token: managedDigest(
        JSON.stringify([name, path, revision, data.packageRevision, text]),
      ),
    };
  };
  if (!approval) {
    const { data, token } = await prepare();
    return { previous: data.text, text, token };
  }
  return managedLock(home, async () => {
    const { data, token } = await prepare();
    if (approval !== token) throw managedStale();
    const target = await safePath(
      join(home, "skills", name),
      data.absolutePath,
    );
    const original = {
      path,
      bytes: await readFile(target),
      mode: (await lstat(target)).mode,
    };
    if (managedDigest(original.bytes) !== revision) throw managedStale();
    const bytes = encodeSkillText(text, original);
    if (bytes.length > limit)
      throw managedError("Use supported text up to 512 KiB.");
    await writeFileAtomic(target, bytes, original.mode, async () => {
      if (
        managedDigest(
          await readFile(await safePath(join(home, "skills", name), target)),
        ) !== revision
      )
        throw managedStale();
    });
    return readMySkill(home, name, path);
  });
}
