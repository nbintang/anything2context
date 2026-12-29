import {
  globalPortableApplicationFiles,
  legacyYamlPath,
  projectApplicationFiles,
} from "@/filesystem/application-file";
import {
  backupPath,
  blockPath,
  blockPin,
  hashBackupBytes,
  invalidBackup,
  maxBackupFileBytes,
  portableCategory,
  readBackupFile,
  tooLarge,
  validatePortableFile,
  canonicalPortablePath,
} from "@/backup/files";
import { legacyPrivateBackupFile } from "@/backup/legacy-visibility";
import {
  projectContextSources,
  readProjectContextSource,
} from "@/context/sources";
import {
  decodeMarkdown,
  maxArchiveBytes,
  maxArchiveFiles,
  rememberArchivePath,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import {
  maxProjectImportBytes,
  readLegacyProjectArchive,
} from "@/projects/archive/legacy";
import { projectRecords } from "@/projects/registry/store";
import { globalSkillDirectory } from "@/skills/configured-source";
import { managedRoot } from "@/skills/managed/paths";
import { readPackageResources } from "@/skills/package-resources";
import { canonicalSkillSource } from "@/skills/project/discovery";
import { portableProjectSkillPackages } from "@/skills/project/distribution";
import { projectContextHome } from "@/workspace/context-home";
import {
  type BackupManifest,
  backupManifestSchema,
  type BackupOptions,
  backupOptionsSchema,
  contextFolder,
  serializeToml,
  legacyPrivateMarkdown,
} from "@anything2context/core";
import { unzipSync, type Zippable, zipSync } from "fflate";
import { portableInstruction } from "@anything2context/core";
import { portableInstructions } from "@/instructions/index";
import { readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

export const backupName = "anything2context-backup.zip";

type Entry = BackupManifest["files"][number];

type Project = BackupManifest["projects"][number];

const manifestName = "manifest.json";

const excluded = [
  "authentication",
  "credentials",
  "runtime-state",
  "repositories",
  "external-agents",
];

const legacyProject: Project = {
  id: "legacy",
  name: "Imported project",
  originalPath: "",
};

type Scope = "global" | "project";

export function archiveFile(
  path: string,
  projectIds: ReadonlySet<string>,
  type: BackupManifest["backup_type"],
) {
  const [root, id, ...tail] = backupPath(path);
  if (root === "global" && type === "full")
    return {
      scope: "global" as const,
      name: path.slice(7),
      project: undefined,
      dependency: false,
    };
  if (
    root === "dependencies" &&
    type === "project" &&
    path.startsWith("dependencies/blocks/")
  )
    return {
      scope: "global" as const,
      name: path.slice("dependencies/".length),
      project: undefined,
      dependency: true,
    };
  if (root === "projects" && id && projectIds.has(id) && tail.length) {
    const name = tail.join("/");
    return { scope: "project" as const, name, project: id, dependency: false };
  }
  throw invalidBackup("File is outside the backup scope: " + path);
}

export function backupFileCategory(file: ReturnType<typeof archiveFile>) {
  const category =
    file.scope === "project" && file.name.startsWith(".native-instructions/") &&
    portableInstruction(file.name.slice(".native-instructions/".length))
      ? "instructions"
      : file.scope === "project" && file.name === "enhancement-history.json"
      ? "enhancement-history"
      : portableCategory(file.scope, file.name);
  if (!category || (file.dependency && category !== "blocks"))
    throw invalidBackup("Unsupported portable file: " + file.name);
  return category;
}

export function backupDirectory(file: ReturnType<typeof archiveFile>) {
  const parts = file.name.split("/");
  if (
    !file.dependency &&
    (((parts[0] === "skills" ||
      (file.scope === "global" && parts[0] === "external-skills")) &&
      parts.length >= 3 &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parts[1]!)) ||
      parts.every(contextFolder))
  )
    return file;
  throw invalidBackup("Unsupported portable directory: " + file.name);
}

export async function collectBackup(
  home: string,
  input: BackupOptions,
  version: string,
) {
  const options = backupOptionsSchema.safeParse(input);
  if (!options.success || (input.type === "project") !== Boolean(input.project))
    throw invalidBackup("Select a registered project or a full backup.");
  const rows = (await projectRecords(home)).filter(
    (row) => !input.project || input.project === row.id,
  );
  if (input.project && !rows.length)
    throw new ContextStoreError(404, "Unknown project.");
  const manifest: BackupManifest = {
    format: "anything2context-backup",
    ...(input.includeInstructions
      ? { schema_version: 4 as const, compatibility: "anything2context-backup/4" as const }
      : { schema_version: 3 as const, compatibility: "anything2context-backup/3" as const }),
    app_version: version,
    backup_type: input.type,
    created_at: new Date().toISOString(),
    complete: true,
    includes_credentials: false,
    projects: [],
    unavailable: [],
    categories: [],
    excluded,
    warnings: [],
    dependencies: [],
    directories: [],
    omitted_paths: [],
    files: [],
  };
  const files: Zippable = Object.create(null);
  const paths = new Map<string, string>();
  const pins = new Map<string, Set<string>>();
  const detected = new Map<string, "included" | "unavailable">();
  let total = 0;
  let checked = 0;
  let checkedBytes = 0;
  function warning(message: string) {
    if (manifest.warnings.length >= maxArchiveFiles) throw tooLarge();
    manifest.warnings.push(message.slice(0, 2048));
  }

  function add(
    path: string,
    bytes: Uint8Array,
    category: string,
    mode: number,
    mtime: number,
  ) {
    rememberArchivePath(paths, backupPath(path));
    total += bytes.byteLength;
    if (
      total > maxArchiveBytes ||
      bytes.byteLength > maxBackupFileBytes ||
      manifest.files.length >= maxArchiveFiles
    )
      throw tooLarge();
    const executable = category === "skills" ? mode & 0o111 : 0;
    files[path] = [bytes, { attrs: (0o100600 | executable) << 16, os: 3 }];
    manifest.files.push({
      path,
      bytes: bytes.byteLength,
      sha256: hashBackupBytes(bytes),
      executable,
      mtime,
    });
  }

  function addDirectory(path: string) {
    if (manifest.files.length + manifest.directories.length >= maxArchiveFiles)
      throw tooLarge();
    rememberArchivePath(paths, backupPath(path), true);
    if (Object.hasOwn(files, path + "/"))
      throw invalidBackup("Duplicate backup directory: " + path);
    files[path + "/"] = [
      new Uint8Array(0),
      { attrs: (0o040700 << 16) | 0x10, os: 3 },
    ];
    manifest.directories.push(path);
  }

  async function collectFile(
    scope: Scope,
    root: string,
    name: string,
    prefix: string,
    project?: string,
    override?: string,
  ) {
    const category = override ?? portableCategory(scope, name);
    if (!category) return false;
    const path = prefix + name;
    backupPath(path);
    if (++checked > maxArchiveFiles) throw tooLarge();
    let sourceName = name;
    let source = await readBackupFile(root, name);
    if (!source && name.endsWith(".toml") && category !== "skills") {
      sourceName = legacyYamlPath(name);
      source = await readBackupFile(root, sourceName);
    }
    if (!source) return false;
    checkedBytes += source.bytes.length;
    if (checkedBytes > maxArchiveBytes) throw tooLarge();
    let bytes;
    try {
      bytes = validatePortableFile(
        scope,
        sourceName,
        category,
        source.bytes,
        true,
        source.mtime,
      );
      if (category === "context" && project) {
        const includes = readProjectContextSource(
          bytes,
          name,
          new Date(source.mtime),
          scope,
        ).document.frontmatter.includes;
        if (
          includes !== undefined &&
          (!Array.isArray(includes) ||
            includes.some(
              (pin) => typeof pin !== "string" || !blockPin.test(pin),
            ))
        )
          throw invalidBackup("Invalid block references: " + path);
        for (const pin of (includes as string[] | undefined) ?? []) {
          const used = pins.get(project) ?? new Set<string>();
          used.add(pin);
          pins.set(project, used);
        }
      }
    } catch (error) {
      manifest.omitted_paths.push(path);
      warning(
        error instanceof ContextStoreError
          ? error.message
          : "Invalid encoding or metadata omitted: " + path,
      );
      return false;
    }
    if (sourceName !== name) warning("Converted legacy YAML to TOML: " + path);
    else if (bytes !== source.bytes)
      warning(
        "Removed machine-specific bindings or prior AI approval from " + path,
      );
    add(path, bytes, category, source.mode, source.mtime);
    return true;
  }

  async function directory(root: string, name: string) {
    const folder = await safePath(root, join(root, name));
    return (await exists(folder))
      ? readdir(folder, { withFileTypes: true })
      : [];
  }

  async function collectScope(
    scope: Scope,
    root: string,
    prefix: string,
    project?: string,
  ) {
    const { canonical, legacy, folders } = await projectContextSources(root);
    for (const path of [...canonical, ...legacy])
      await collectFile(
        scope,
        root,
        relative(root, path).split(sep).join("/"),
        prefix,
        project,
      );
    for (const folder of folders)
      if (!(await directory(root, folder)).length)
        addDirectory(prefix + folder);
    for (const name of scope === "global"
      ? globalPortableApplicationFiles
      : projectApplicationFiles.filter((path) => path !== "skill-sources.toml"))
      await collectFile(scope, root, name, prefix, project);
    if (scope !== "global") return;
    for (const entry of await directory(root, "templates"))
      if (entry.isFile())
        await collectFile(scope, root, "templates/" + entry.name, prefix);
    for (const folder of await directory(root, "blocks"))
      if (folder.isDirectory() && /^[a-z0-9][a-z0-9-]*$/.test(folder.name))
        for (const entry of await directory(root, "blocks/" + folder.name)) {
          const pin = folder.name + "@" + entry.name.slice(0, -3);
          if (
            entry.isFile() &&
            entry.name.endsWith(".md") &&
            blockPin.test(pin)
          ) {
            const added = await collectFile(
              scope,
              root,
              blockPath(pin),
              prefix,
            );
            detected.set(pin, added ? "included" : "unavailable");
          }
        }
  }

  async function collectGlobalSkills(
    source: string,
    kind: "skills" | "external-skills",
  ) {
    if (!(await exists(source))) {
      warning("Configured global skill directory is unavailable.");
      return;
    }
    const budget = { bytes: checkedBytes, files: checked };
    for (const entry of await directory(source, "")) {
      if (
        !entry.isDirectory() ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)
      )
        continue;
      const base = kind + "/" + entry.name + "/";
      let resources;
      try {
        if (
          !(await exists(
            await safePath(source, join(source, entry.name, "SKILL.md")),
          ))
        )
          continue;
        resources = await readPackageResources(source, entry.name, budget);
        const metadata = resources.files.find(
          (file) => file.path === "SKILL.md",
        );
        if (!metadata) throw invalidBackup("Missing SKILL.md.");
        for (const file of resources.files) {
          backupPath(base + file.path);
          validatePortableFile(
            "global",
            base + file.path,
            "skills",
            file.bytes,
            true,
            file.modified ?? 0,
          );
        }
      } catch (error) {
        if (budget.files > maxArchiveFiles || budget.bytes > maxArchiveBytes)
          throw tooLarge();
        manifest.omitted_paths.push("global/" + base.slice(0, -1));
        warning(
          "Global skill omitted: " +
            base +
            (error instanceof ContextStoreError
              ? " (" + error.message + ")"
              : " (invalid or unavailable)"),
        );
        continue;
      }
      for (const file of resources.files)
        add(
          "global/" + base + file.path,
          file.bytes,
          "skills",
          file.mode,
          file.modified ?? 0,
        );
      for (const folder of resources.directories)
        if (!resources.files.some((file) => file.path.startsWith(folder + "/")))
          addDirectory("global/" + base + folder);
      if (kind === "skills")
        await collectFile(
          "global",
          home,
          "managed-skill-metadata/" + entry.name + ".toml",
          "global/",
        );
    }
    checked = Math.max(checked, budget.files);
    checkedBytes = Math.max(checkedBytes, budget.bytes);
  }

  if (input.type === "full") {
    await collectScope("global", home, "global/");
    const managed = await managedRoot(home);
    if (await exists(managed)) await collectGlobalSkills(managed, "skills");
    const external = await globalSkillDirectory(home);
    if (external && relative(managed, external) !== "")
      await collectGlobalSkills(external, "external-skills");
  }
  for (const row of rows) {
    const project = { id: row.id, name: row.name, originalPath: row.path };
    if (!row.available) {
      manifest.unavailable.push({
        ...project,
        reason: "Missing, inaccessible, or uninitialized project directory.",
      });
      continue;
    }
    const prefix = "projects/" + row.id + "/";
    const start = manifest.files.length;
    const directoriesAtStart = manifest.directories.length;
    const omissionsAtStart = manifest.omitted_paths.length;
    try {
      await collectScope(
        "project",
        projectContextHome(row.path),
        prefix,
        row.id,
      );
      await collectProjectSkills(row.path, row.id, prefix);
      if (input.includeInstructions) {
        const selected = await portableInstructions(home, row.path);
        for (const file of selected.documents) {
          const path = prefix + ".native-instructions/" + file.path;
          validatePortableFile("project", path, "instructions", file.bytes, true, 0);
          add(path, file.bytes, "instructions", 0, 0);
        }
        if (selected.omitted) warning(row.id + " · Restricted native instructions were omitted.");
      }
    } catch (error) {
      if (error instanceof ContextStoreError && error.status === 413)
        throw error;
      for (const file of manifest.files.splice(start)) {
        delete files[file.path];
        total -= file.bytes;
      }
      for (const path of manifest.directories.splice(directoriesAtStart))
        delete files[path + "/"];
      manifest.omitted_paths.splice(omissionsAtStart);
      pins.delete(row.id);
      manifest.unavailable.push({
        ...project,
        reason: "Could not read or validate managed project data.",
      });
      continue;
    }
    manifest.projects.push(project);
  }

  async function collectProjectSkills(
    root: string,
    id: string,
    prefix: string,
  ) {
    const { resources, omitted, warnings, selectedNames, hasPolicy } =
      await portableProjectSkillPackages(root);
    for (const message of warnings) warning(id + " Â· " + message);
    for (const name of omitted) {
      const path = prefix + "skills/" + name;
      manifest.omitted_paths.push(path);
      warning(
        "Skill with unsafe resources or possible credentials omitted: " + path,
      );
    }
    const groups = new Map<string, typeof resources>();
    for (const file of resources.filter((entry) => !entry.directory)) {
      const name = file.path
        .slice(canonicalSkillSource.length + 1)
        .split("/")[0]!;
      const group = groups.get(name) ?? [];
      group.push(file);
      groups.set(name, group);
    }
    const included: string[] = [];
    for (const [name, group] of groups) {
      const base = "skills/" + name + "/";
      try {
        for (const file of group) {
          const path =
            "skills/" + file.path.slice(canonicalSkillSource.length + 1);
          backupPath(path);
          validatePortableFile("project", path, "skills", file.bytes, true, 0);
        }
      } catch (error) {
        manifest.omitted_paths.push(prefix + base.slice(0, -1));
        warning(
          error instanceof ContextStoreError
            ? error.message
            : "Invalid project skill omitted: " + base,
        );
        continue;
      }
      for (const file of group)
        add(
          prefix + "skills/" + file.path.slice(canonicalSkillSource.length + 1),
          file.bytes,
          "skills",
          file.mode,
          file.modified,
        );
      if (selectedNames.has(name))
        included.push(canonicalSkillSource + "/" + name);
      for (const folder of resources.filter(
        (entry) =>
          entry.directory &&
          entry.path.startsWith(canonicalSkillSource + "/" + name + "/"),
      )) {
        const path =
          "skills/" + folder.path.slice(canonicalSkillSource.length + 1, -1);
        if (!group.some((file) => file.path.startsWith(folder.path)))
          addDirectory(prefix + path);
      }
    }
    if (hasPolicy) {
      warning(
        "Project skills are collected from selected sources and restored in .agents/skills: " +
          id,
      );
      const selection = included.length
        ? {
            schema_version: 1,
            mode: "single",
            sources: [canonicalSkillSource],
            packages: included.sort(),
          }
        : { schema_version: 1, mode: "skip" };
      add(
        prefix + "skill-sources.toml",
        Buffer.from(serializeToml(selection)),
        "skill-source-selection",
        0,
        0,
      );
    }

    const history = "ai-history-" + id + ".json";
    const present = await readBackupFile(home, history);
    if (present && !input.includeEnhancementHistory)
      warning("Enhancement history omitted: " + id);
    if (present && input.includeEnhancementHistory) {
      const path = prefix + "enhancement-history.json";
      try {
        validatePortableFile(
          "project",
          path,
          "enhancement-history",
          present.bytes,
          true,
          present.mtime,
        );
      } catch (error) {
        warning(
          error instanceof ContextStoreError
            ? error.message
            : "Invalid enhancement history omitted: " + id,
        );
        return;
      }
      add(path, present.bytes, "enhancement-history", 0, present.mtime);
    }
  }

  for (const [project, requested] of pins) {
    for (const pin of requested) {
      let status: BackupManifest["dependencies"][number]["status"] =
        detected.get(pin) ?? "unavailable";
      if (input.type === "project")
        status = !input.includeDependencies
          ? "omitted"
          : (await collectFile("global", home, blockPath(pin), "dependencies/"))
            ? "included"
            : "unavailable";
      manifest.dependencies.push({ project, pin, status });
    }
  }
  manifest.complete = manifest.unavailable.length === 0;
  if (manifest.files.length + manifest.directories.length > maxArchiveFiles)
    throw tooLarge();
  const projectIds = new Set(manifest.projects.map((project) => project.id));
  manifest.categories = [
    ...new Set(
      manifest.files.map((file) =>
        backupFileCategory(
          archiveFile(file.path, projectIds, manifest.backup_type),
        ),
      ),
    ),
  ].sort();
  if (!backupManifestSchema.safeParse(manifest).success)
    throw invalidBackup("Backup manifest exceeds format limits.");
  const contents = Buffer.from(JSON.stringify(manifest, null, 2));
  if (contents.length > 4 * 1024 * 1024) throw tooLarge();
  const canDownload =
    input.type === "project"
      ? manifest.complete
      : manifest.complete || Boolean(input.allowPartial);
  const token = hashBackupBytes(
    JSON.stringify([input, { ...manifest, created_at: "" }]),
  );
  return {
    manifest,
    canDownload,
    token,
    archive: () => {
      if (!canDownload)
        throw invalidBackup(
          "Resolve unavailable projects or explicitly allow a partial full backup.",
        );
      files[manifestName] = contents;
      const zip = zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) });
      if (zip.byteLength > maxProjectImportBytes) throw tooLarge();
      return zip;
    },
  };
}

export function inspectBackup(archive: Uint8Array) {
  if (archive.byteLength > maxProjectImportBytes) throw tooLarge();
  const paths = new Map<string, string>();
  const rawNames = new Set<string>();
  let entries = 0;
  let manifested = false;
  try {
    const header = unzipSync(archive, {
      filter(file) {
        if (++entries > maxArchiveFiles * 2 + 1) throw tooLarge();
        if (file.name.toLowerCase() === manifestName) {
          if (
            file.name !== manifestName ||
            manifested ||
            file.compression !== 0 ||
            file.size !== file.originalSize ||
            file.size > 4 * 1024 * 1024 ||
            ![0, 8].includes(file.attrs >>> 28) ||
            file.attrs & 0x400
          )
            throw invalidBackup("Invalid backup manifest entry.");
          manifested = true;
          return true;
        }
        return false;
      },
    });
    if (!manifested) return adaptLegacy(archive);

    const raw: unknown = JSON.parse(decodeMarkdown(header[manifestName]!));
    if (![1, 2, 3, 4].includes(objectVersion(raw) as number))
      throw invalidBackup("Unsupported backup schema version.");
    const parsed = backupManifestSchema.safeParse(raw);
    if (!parsed.success)
      throw invalidBackup("Invalid Anything2Context backup manifest.");
    const manifest = parsed.data;
    const ids = new Set(manifest.projects.map((project) => project.id));
    const allIds = [...manifest.projects, ...manifest.unavailable].map(
      (project) => project.id.toLowerCase(),
    );
    if (
      new Set(allIds).size !== allIds.length ||
      manifest.complete !== !manifest.unavailable.length ||
      (manifest.backup_type === "project" &&
        (ids.size !== 1 || !manifest.complete))
    )
      throw invalidBackup(
        "Inconsistent or duplicate project identities in manifest.",
      );
    const inventory = new Map<string, Entry>();
    const directories = new Set(manifest.directories);
    for (const path of manifest.omitted_paths)
      archiveFile(path, ids, manifest.backup_type);
    if (
      directories.size !== manifest.directories.length ||
      directories.size + manifest.files.length > maxArchiveFiles
    )
      throw tooLarge();
    for (const path of directories) {
      rememberArchivePath(paths, backupPath(path), true);
      backupDirectory(archiveFile(path, ids, manifest.backup_type));
    }
    let total = 0;
    const canonicalFiles = new Set<string>();
    for (const file of manifest.files) {
      rememberArchivePath(paths, backupPath(file.path));
      const mapped = archiveFile(file.path, ids, manifest.backup_type);
      const category = backupFileCategory(mapped);
      const canonical = canonicalPortablePath(mapped.scope, mapped.name);
      const destination =
        file.path.slice(0, -mapped.name.length) +
        canonical.normalize("NFC").toLowerCase();
      if (
        canonicalFiles.has(destination) ||
        (manifest.schema_version >= 3 && canonical !== mapped.name) ||
        (category === "instructions" && manifest.schema_version !== 4)
      )
        throw invalidBackup(
          "Conflicting or obsolete configuration path: " + file.path,
        );
      canonicalFiles.add(destination);
      if (
        file.executable & ~0o111 ||
        (file.executable && category !== "skills")
      )
        throw invalidBackup("Invalid file mode: " + file.path);
      if (
        file.bytes > maxBackupFileBytes ||
        (total += file.bytes) > maxArchiveBytes
      )
        throw tooLarge();
      inventory.set(file.path, file);
    }
    const extracted = unzipSync(archive, {
      filter(file) {
        if (file.name === manifestName) return false;
        if (
          file.name.endsWith("/") &&
          directories.has(file.name.slice(0, -1))
        ) {
          if (
            rawNames.has(file.name) ||
            file.compression !== 0 ||
            file.size !== 0 ||
            file.originalSize !== 0 ||
            file.attrs & 0x400 ||
            ![0, 4].includes(file.attrs >>> 28)
          )
            throw invalidBackup("Unexpected directory entry: " + file.name);
          rawNames.add(file.name);
          return false;
        }
        const expected = inventory.get(file.name);
        if (
          rawNames.has(file.name) ||
          !expected ||
          file.attrs & 0x400 ||
          ![0, 8].includes(file.attrs >>> 28) ||
          file.compression !== 0 ||
          file.size !== expected.bytes ||
          file.originalSize !== expected.bytes
        )
          throw invalidBackup(
            "Unexpected or unsupported ZIP entry: " + file.name,
          );
        rawNames.add(file.name);
        return true;
      },
    });
    if (rawNames.size !== inventory.size + directories.size)
      throw invalidBackup("Archive is missing an inventoried entry.");
    const files = new Map(Object.entries(extracted));
    const skillRoots = new Set<string>();
    const categories = new Set<string>();
    let privateData = false;
    for (const [path, bytes] of files) {
      const file = inventory.get(path)!;
      if (hashBackupBytes(bytes) !== file.sha256)
        throw invalidBackup("Checksum mismatch: " + path);
      const mapped = archiveFile(path, ids, manifest.backup_type);
      const category = backupFileCategory(mapped);
      categories.add(category);
      if (manifest.schema_version === 1)
        privateData ||= legacyPrivateBackupFile(category, bytes);
      validatePortableFile(
        mapped.scope,
        mapped.name,
        category,
        bytes,
        false,
        file.mtime,
      );
      if (category === "skills") {
        const root = path
          .split("/")
          .slice(0, mapped.project ? 4 : 3)
          .join("/");
        skillRoots.add(root);
        if (manifest.schema_version === 1 && path === root + "/SKILL.md")
          privateData ||= legacyPrivateMarkdown(decodeMarkdown(bytes));
      }
    }
    for (const root of skillRoots)
      if (!files.has(root + "/SKILL.md"))
        throw invalidBackup("Missing SKILL.md: " + root);
    for (const path of directories) {
      const file = archiveFile(path, ids, manifest.backup_type);
      if (/^(skills|external-skills)\//.test(file.name)) {
        const root = path
          .split("/")
          .slice(0, file.project ? 4 : 3)
          .join("/");
        if (!skillRoots.has(root))
          throw invalidBackup("Skill directory has no package: " + path);
      }
    }
    if (
      (manifest.schema_version === 1 &&
        privateData !== manifest.includes_private) ||
      JSON.stringify([...categories].sort()) !==
        JSON.stringify([...manifest.categories].sort())
    )
      throw invalidBackup(
        "Manifest privacy or included categories do not match archive contents.",
      );
    for (const dependency of manifest.dependencies) {
      const included = files.has(
        (manifest.backup_type === "full" ? "global/" : "dependencies/") +
          blockPath(dependency.pin),
      );
      if (
        !ids.has(dependency.project) ||
        included !== (dependency.status === "included")
      )
        throw invalidBackup(
          "Manifest dependency does not match archive contents.",
        );
    }
    return { manifest, files, legacy: false };
  } catch (error) {
    if (error instanceof ContextStoreError) throw error;
    throw invalidBackup("Invalid ZIP, manifest, or portable file metadata.");
  }
}

function objectVersion(raw: unknown) {
  return raw !== null && typeof raw === "object" && "schema_version" in raw
    ? raw.schema_version
    : undefined;
}

function adaptLegacy(archive: Uint8Array) {
  const legacy = readLegacyProjectArchive(archive, "both");
  const files = new Map<string, Uint8Array>();
  const manifest: BackupManifest = {
    format: "anything2context-backup",
    schema_version: 1,
    app_version: "legacy",
    backup_type: "project",
    created_at: new Date(0).toISOString(),
    complete: true,
    includes_credentials: false,
    includes_private: true,
    compatibility: "anything2context-backup/1",
    projects: [legacyProject],
    unavailable: [],
    categories: [],
    excluded,
    warnings: [
      "Legacy project ZIP. Source version, date, and checksums were unavailable.",
    ],
    dependencies: [],
    directories: [],
    omitted_paths: [],
    files: [],
  };
  const paths = new Map<string, string>();
  const categories = new Set<string>();
  for (const [path, source] of legacy.files) {
    const name = path.startsWith(canonicalSkillSource + "/")
      ? "skills/" + path.slice(canonicalSkillSource.length + 1)
      : path.startsWith(".a2c/")
        ? path.slice(".a2c/".length)
        : path;
    const category = portableCategory("project", name);
    if (!category) throw invalidBackup("Unsupported legacy file: " + name);
    const bytes = validatePortableFile(
      "project",
      name,
      category,
      source,
      true,
      0,
    );
    const target = "projects/legacy/" + name;
    rememberArchivePath(paths, backupPath(target));
    files.set(target, bytes);
    categories.add(category);
    manifest.files.push({
      path: target,
      bytes: bytes.byteLength,
      sha256: hashBackupBytes(bytes),
      executable: legacy.modes.get(path) ?? 0,
      mtime: 0,
    });
  }
  for (const directory of legacy.directories) {
    if (
      !directory.startsWith(canonicalSkillSource + "/") ||
      directory.slice(0, -1).split("/").length < 4 ||
      [...legacy.files.keys()].some((file) => file.startsWith(directory))
    )
      continue;
    const path =
      "projects/legacy/skills/" +
      directory.slice(canonicalSkillSource.length + 1, -1);
    backupDirectory(archiveFile(path, new Set(["legacy"]), "project"));
    rememberArchivePath(paths, backupPath(path), true);
    manifest.directories.push(path);
  }
  manifest.categories = [...categories].sort();
  return { manifest, files, legacy: true };
}
