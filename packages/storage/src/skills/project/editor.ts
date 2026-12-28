import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import {
  packageFileResult,
  selectedResource,
  type SkillFileRequest,
} from "@/skills/file-preview";
import {
  digest,
  encodeSkillText,
  invalid,
  key,
  maxSkillTextBytes,
  resourceRevision,
  restrictedResource,
  stale,
  textEncoding,
  textResource,
} from "@/skills/package-resources";
import { privateSkillRoot, writableSource } from "@/skills/project/discovery";
import { knownOrigins, selectedPackages } from "@/skills/project/inventory";
import { configSource, withManagerLock } from "@/skills/project/manager";
import { inspectSkill, manifestIssue } from "@/skills/project/package-files";
import { parseConfiguration, parseSkill } from "@anything2context/core";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join, relative } from "node:path";

const editableSkillFile =
  /\.(?:md|markdown|txt|json|ya?ml|toml|js|ts|py|sh|ps1|bat|css|html|xml|ini|csv|rs|go|rb)$/i;

export async function previewProjectSkillFile(
  project: string,
  path: string,
  request: SkillFileRequest,
) {
  const item = await inspectSkill(project, path, selectedResource(request));
  const result = packageFileResult(item, request);
  const file = result.data.resource?.file;
  if (file && result.data.resource?.preview.kind === "text") {
    file.editable =
      file.size <= maxSkillTextBytes &&
      editableSkillFile.test(request.file) &&
      writableSource(item.source, item.state) &&
      (await access(join(item.folder, request.file), constants.W_OK).then(
        () => true,
        () => false,
      )) &&
      (await access(item.folder, constants.W_OK).then(
        () => true,
        () => false,
      ));
  }
  return result;
}

export async function changeProjectSkillFolder(
  project: string,
  path: string,
  operation: "file" | "folder" | "move" | "remove" | "copy",
  from?: string,
  to?: string,
  approval?: string,
) {
  function validatePath(value: string | undefined) {
    const parts = value?.split("/") ?? [];
    if (
      !parts.length ||
      parts.length > 64 ||
      parts.some(
        (part) =>
          !part ||
          isUnsafeArchiveSegment(part) ||
          isExcludedArchiveSegment(part),
      )
    )
      throw invalid("Enter a safe path relative to the skill folder.");
    return parts.join("/");
  }

  async function prepare() {
    const item = await inspectSkill(project, path);
    if (!writableSource(item.source, item.state))
      throw invalid("This skill source is read only.");
    const source =
      operation === "folder" || operation === "file"
        ? undefined
        : validatePath(from);
    const destination = operation === "remove" ? undefined : validatePath(to);
    const paths = [...item.directories, ...item.files.map((file) => file.path)];
    const copiedFile =
      operation === "copy"
        ? item.files.find((file) => file.path === source)
        : undefined;
    if (source && (source === "SKILL.md" || !paths.includes(source)))
      throw invalid("Choose an existing resource other than SKILL.md.");
    if (operation === "copy" && !copiedFile)
      throw invalid("Choose an existing supporting file.");
    if (
      (operation === "file" || copiedFile) &&
      (item.files.length >= maxArchiveFiles ||
        item.files.reduce(
          (bytes, file) => bytes + file.bytes.length,
          copiedFile?.bytes.length ?? 0,
        ) > maxArchiveBytes)
    )
      throw invalid("Skill package resource limit exceeded.");
    const affected = source
      ? paths.filter(
          (entry) => entry === source || entry.startsWith(source + "/"),
        )
      : [destination!];
    if (destination) {
      const parent = destination.split("/").slice(0, -1).join("/");
      if (
        (parent && !item.directories.includes(parent)) ||
        key(destination) === key("SKILL.md") ||
        paths.some((entry) => key(entry) === key(destination)) ||
        (source &&
          (destination.startsWith(source + "/") ||
            affected.some(
              (entry) =>
                (destination + entry.slice(source.length)).split("/").length >
                64,
            )))
      )
        throw invalid(
          "Choose an unused path in an existing folder outside the moved folder.",
        );
      if (operation === "folder" && item.directories.length >= maxArchiveFiles)
        throw invalid("Skill package has too many directories.");
    }
    const revision = resourceRevision(item);
    return {
      affected,
      copiedFile,
      destination,
      folder: item.folder,
      source,
      token: digest(
        JSON.stringify([path, operation, source, destination, revision]),
      ),
    };
  }

  if (approval === undefined) {
    const plan = await prepare();
    return { token: plan.token, affected: plan.affected };
  }
  return withManagerLock(project, async () => {
    const plan = await prepare();
    if (approval !== plan.token) throw stale();
    const destination =
      plan.destination &&
      (await safePath(project, join(plan.folder, plan.destination)));
    if (destination && (await exists(destination))) throw stale();
    if (operation === "folder") {
      await mkdir(destination!);
    } else if (operation === "file" || plan.copiedFile) {
      await writeFile(destination!, plan.copiedFile?.bytes ?? "", {
        flag: "wx",
        mode: plan.copiedFile?.mode ?? 0o600,
      });
    } else {
      const source = await safePath(project, join(plan.folder, plan.source!));
      if (destination) {
        await rename(source, destination);
      } else {
        const trash = await safePath(
          project,
          join(project, privateSkillRoot, "skill-trash"),
        );
        await mkdir(trash, { recursive: true, mode: 0o700 });
        const batch = await mkdtemp(join(trash, "resource-"));
        const recovery = join(batch, "resource");
        const original = join(batch, "original-path.txt");
        try {
          await writeFile(original, path + "/" + plan.source + "\n", {
            flag: "wx",
            mode: 0o600,
          });
          await rename(source, recovery);
        } catch (error) {
          await unlink(original).catch(() => undefined);
          await rmdir(batch).catch(() => undefined);
          throw error;
        }
        return { backup: relative(project, recovery).split("\\").join("/") };
      }
    }
    return { destination: plan.destination };
  });
}

export async function readManagedSkill(
  project: string,
  path: string,
  filePath = "SKILL.md",
) {
  const item = await inspectSkill(project, path);
  const manifest = item.files.find((file) => file.path === "SKILL.md");
  const file = item.files.find((file) => file.path === filePath);
  if (!file && filePath !== "SKILL.md")
    throw new ContextStoreError(404, "Package file not found.");
  const manifestText = textResource(manifest);
  const issue =
    manifestText === undefined
      ? "SKILL.md is missing, exceeds 512 KiB, or has an unsupported encoding."
      : manifestIssue(path, item.name, manifestText);
  const issues = issue ? [issue] : [];
  const diagnostics: string[] = [];
  const absolutePath = join(item.folder, filePath);
  const text =
    editableSkillFile.test(filePath) && file && !restrictedResource(file)
      ? textResource(file)
      : undefined;
  const revision = file && digest(file.bytes);
  const writable =
    editableSkillFile.test(filePath) &&
    text !== undefined &&
    writableSource(item.source, item.state) &&
    (await Promise.all([
      access(absolutePath, constants.W_OK),
      access(item.folder, constants.W_OK),
    ]).then(
      () => true,
      () => false,
    ));
  const canManageFolders =
    writableSource(item.source, item.state) &&
    (await access(item.folder, constants.W_OK).then(
      () => true,
      () => false,
    ));
  const selected = (await selectedPackages(project)).some(
    (pkg) => pkg.path === path,
  );
  const configuration = await configSource(project);
  const rule = parseConfiguration(configuration.source, configuration.format)
    .skills[item.name];
  const version =
    manifestText && !issue
      ? parseSkill(manifestText, filePath, "project").metadata.version
      : undefined;
  if (rule?.enabled && rule.version && rule.version !== version)
    diagnostics.push("The package does not match the activated version pin.");
  const modified = file
    ? (await lstat(await safePath(project, absolutePath))).mtime.toISOString()
    : undefined;
  return {
    path,
    file: filePath,
    name: item.name,
    source: item.source,
    absolutePath,
    resource: packageFileResult(item, { file: filePath }).data.resource,
    text,
    encoding: file && text !== undefined ? textEncoding(file) : undefined,
    revision,
    modified,
    writable,
    canManageFolders,
    issues,
    diagnostics,
    active:
      selected &&
      rule?.enabled === true &&
      (!rule.version || rule.version === version),
    canActivate:
      selected &&
      !issues.length &&
      !diagnostics.length &&
      !item.files.some(restrictedResource),
    files: item.files.map((file) => file.path),
    openableFiles: item.files.map((file) => file.path),
    directories: item.directories,
    provenance: knownOrigins(item.state.provenance?.[path]),
  };
}

export async function updateSkillDocument(
  project: string,
  path: string,
  text: string,
  revision: string | undefined,
  approval?: string,
  filePath = "SKILL.md",
) {
  async function prepare() {
    const item = await inspectSkill(project, path);
    const file = item.files.find((entry) => entry.path === filePath);
    const previous = textResource(file);
    if (
      !file ||
      restrictedResource(file) ||
      !editableSkillFile.test(filePath) ||
      previous === undefined ||
      !writableSource(item.source, item.state)
    )
      throw invalid("This file cannot be edited in this source.");
    if (revision !== digest(file.bytes)) throw stale();
    const bytes = encodeSkillText(text, file);
    if (text.includes("\0") || bytes.length > maxSkillTextBytes)
      throw invalid("Use valid text up to 512 KiB.");
    const issue =
      filePath === "SKILL.md" && manifestIssue(path, item.name, text);
    if (issue) throw invalid(issue);
    if (restrictedResource({ ...file, bytes }))
      throw invalid(`Possible secret or excluded resource: ${filePath}`);
    const configuration = await configSource(project);
    const rule = parseConfiguration(configuration.source, configuration.format)
      .skills[item.name];
    if (
      filePath === "SKILL.md" &&
      rule?.enabled &&
      rule.version &&
      parseSkill(text, path, "project").metadata.version !== rule.version
    )
      throw invalid(
        "Deactivate the pinned skill or keep its configured version.",
      );
    return {
      previous,
      bytes,
      file,
      folder: item.folder,
      token: digest(JSON.stringify([path, filePath, revision, text])),
    };
  }
  if (approval === undefined) {
    const { previous, token } = await prepare();
    return { previous, token };
  }
  return withManagerLock(project, async () => {
    const plan = await prepare();
    if (approval !== plan.token) throw stale();
    const target = await safePath(project, join(plan.folder, filePath));
    await writeFileAtomic(target, plan.bytes, plan.file.mode, async () => {
      await prepare();
    });
    return { revision: digest(plan.bytes) };
  });
}
