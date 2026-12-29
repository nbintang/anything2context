import { instructionStore } from "@/instructions/index";
import {
  applicationFile,
  globalPortableApplicationFiles,
  legacyYamlPath,
  projectApplicationFiles,
} from "@/filesystem/application-file";
import {
  archiveFile,
  backupDirectory,
  backupFileCategory,
  inspectBackup,
} from "@/backup/archive";
import {
  backupPath,
  blockPath,
  canonicalPortablePath,
  destinationHasCredential,
  hashBackupBytes,
  invalidBackup,
  maxBackupFileBytes,
  portableCategory,
  readBackupFile,
  tooLarge,
} from "@/backup/files";
import { legacyPrivateBackupFile } from "@/backup/legacy-visibility";
import { projectContextSources } from "@/context/sources";
import {
  decodeMarkdown,
  maxArchiveBytes,
  maxArchiveFiles,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import { restrictPrivateDirectory } from "@/filesystem/private-directory";
import { withProjectRegistryLock } from "@/projects/registry/lock";
import { projectRoot, readProjectRegistry } from "@/projects/registry/store";
import { writableManagedRoot } from "@/skills/managed/paths";
import { skillResourceHasSecret } from "@/skills/package-resources";
import { canonicalSkillSource } from "@/skills/project/discovery";
import { projectContextHome } from "@/workspace/context-home";
import { discoverProject } from "@/workspace/discovery";
import {
  renderDiff,
  type RestoreOptions,
  restoreOptionsSchema,
  convertYamlConfiguration,
  serializeToml,
  legacyPrivateMarkdown,
} from "@anything2context/core";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rmdir, unlink } from "node:fs/promises";
import {
  basename as contextBasename,
  dirname,
  join,
  relative,
  sep,
} from "node:path";

type Data = NonNullable<Awaited<ReturnType<typeof readBackupFile>>>;

type Action = "create" | "update" | "delete" | "skip" | "keep" | "conflict";

interface Change {
  label: string;
  root: string;
  name: string;
  before?: Data;
  legacy?: { name: string; before?: Data };
  after?: Data;
  action: Action;
  directory?: boolean;
}

interface SnapshotFile {
  root: string;
  name: string;
  before?: { sha256: string; mode: number; mtime: number };
  after?: { sha256: string; mode: number; mtime: number };
  directory?: boolean;
}

interface Journal {
  schema_version: 1;
  state: "pending" | "committed" | "rolled-back";
  files: SnapshotFile[];
}

const portableKey = (path: string) => path.normalize("NFC").toLowerCase();

const stale = () =>
  new ContextStoreError(
    412,
    "Restore destination changed. Review a new restore preview.",
  );

const archiveData = (bytes: Uint8Array, mode = 0o600, mtime = 0): Data => ({
  bytes: Buffer.from(bytes),
  mode,
  mtime,
});

const describe = (data?: Data) =>
  data && {
    sha256: hashBackupBytes(data.bytes),
    mode: data.mode,
    mtime: data.mtime,
  };

const sameBytes = (data: Data | undefined, sha256?: string) =>
  data ? hashBackupBytes(data.bytes) === sha256 : sha256 === undefined;

const sameRevision = (
  data: Data | undefined,
  expected?: SnapshotFile["before"],
) =>
  sameBytes(data, expected?.sha256) &&
  (!data || (data.mode === expected?.mode && data.mtime === expected.mtime));

function pathInHome(name: string) {
  return name.startsWith("external-skills/")
    ? "managed-skill-recovery/" + name
    : name;
}

function pathInProject(root: string, name: string) {
  return name.startsWith("skills/")
    ? canonicalSkillSource + name.slice(6)
    : contextBasename(projectContextHome(root)) + "/" + name;
}

async function checkDestination(root: string, name: string) {
  let folder = await safePath(root);
  for (const part of backupPath(name)) {
    if (await exists(folder)) {
      if (!(await lstat(folder)).isDirectory())
        throw invalidBackup("A file occupies a restore directory: " + name);
      // A case-only or Unicode-normalization alias can refer to the same file on another OS.
      for (const entry of await readdir(folder))
        if (entry !== part && portableKey(entry) === portableKey(part))
          throw invalidBackup(
            "Case or Unicode collision at destination: " + name,
          );
    }
    folder = await safePath(root, join(folder, part));
  }
}

async function existingPortable(
  root: string,
  scope: "global" | "project",
  includeSkills: boolean,
) {
  const own = scope === "project" ? projectContextHome(root) : root;
  const paths = new Set<string>();
  const { canonical, legacy } = await projectContextSources(own);
  for (const path of [...canonical, ...legacy])
    paths.add(relative(own, path).split(sep).join("/"));
  const configurationFiles =
    scope === "project"
      ? projectApplicationFiles
      : globalPortableApplicationFiles;
  for (const path of configurationFiles) {
    paths.add(path);
    paths.add(legacyYamlPath(path));
  }
  async function walk(relativePath: string, mapped: string, depth: number) {
    const folder = await safePath(own, join(own, relativePath));
    if (!(await exists(folder))) return;
    if (depth > 64) throw tooLarge();
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = mapped + "/" + entry.name;
      try {
        backupPath(path);
      } catch {
        continue;
      }
      if (entry.isDirectory())
        await walk(relativePath + "/" + entry.name, path, depth + 1);
      if (entry.isFile() && portableCategory(scope, path)) paths.add(path);
      if (paths.size > maxArchiveFiles) throw tooLarge();
    }
  }
  if (scope === "global") {
    await walk("blocks", "blocks", 0);
    await walk("templates", "templates", 0);
    await walk("managed-skill-metadata", "managed-skill-metadata", 0);
    if (includeSkills) await walk("skills", "skills", 0);
  }
  if (scope === "project" && includeSkills) {
    // Only packages with an actual SKILL.md are owned by the skill library.
    const folder = await safePath(root, join(root, canonicalSkillSource));
    if (await exists(folder)) {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (
          !entry.isDirectory() ||
          !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)
        )
          continue;
        const base = canonicalSkillSource + "/" + entry.name;
        if (!(await exists(await safePath(root, join(root, base, "SKILL.md")))))
          continue;
        async function skillFiles(path: string, depth: number) {
          if (depth > 64) throw tooLarge();
          for (const child of await readdir(
            await safePath(root, join(root, path)),
            { withFileTypes: true },
          )) {
            const name = path + "/" + child.name;
            try {
              backupPath(name);
            } catch {
              continue;
            }
            if (child.isDirectory()) await skillFiles(name, depth + 1);
            if (child.isFile())
              paths.add(
                "skills/" + name.slice(canonicalSkillSource.length + 1),
              );
            if (paths.size > maxArchiveFiles) throw tooLarge();
          }
        }
        await skillFiles(base, 0);
      }
    }
  }
  return paths;
}

async function planRestore(
  home: string,
  archive: Uint8Array,
  input: RestoreOptions,
) {
  const parsed = restoreOptionsSchema.safeParse(input);
  if (!parsed.success)
    throw invalidBackup(
      "Invalid restore mode, project mappings, or conflict decisions.",
    );
  const options = parsed.data;
  const { manifest, files, legacy } = inspectBackup(archive);
  const full = manifest.backup_type === "full";
  if ((full && options.mode === "new") || (!full && options.mode === "fresh"))
    throw invalidBackup("The restore mode does not match the backup scope.");
  const registry = await readProjectRegistry(home);
  if (options.mode === "fresh" && registry.projects.length)
    throw invalidBackup(
      "Fresh restore requires an installation with no registered projects.",
    );
  const reviewedIds = new Set(manifest.projects.map((project) => project.id));
  if (Object.keys(options.destinations).some((key) => !reviewedIds.has(key)))
    throw invalidBackup(
      "A project mapping refers to a project outside the backup.",
    );
  const archiveHash = hashBackupBytes(archive);
  const mappings = new Map<
    string,
    {
      source: string;
      id: string;
      name: string;
      root: string;
      deferred: boolean;
    }
  >();
  const records = registry.projects.map((project) => ({ ...project }));
  const roots = new Set<string>();
  const warnings = [...manifest.warnings];
  for (const project of manifest.projects) {
    const existing = records.find(
      (row) => portableKey(row.id) === portableKey(project.id),
    );
    const selected = Object.hasOwn(options.destinations, project.id)
      ? options.destinations[project.id]
      : options.mode === "new"
        ? undefined
        : existing?.path;
    if (selected === undefined)
      throw invalidBackup(
        "Choose a destination for " + project.name + " or defer registration.",
      );
    const deferred = selected === null;
    const restoreId =
      existing && options.mode !== "new"
        ? existing.id
        : existing || legacy
          ? hashBackupBytes(
              JSON.stringify([project.id, selected, archiveHash]),
            ).slice(0, 32)
          : project.id;
    const root = deferred
      ? await safePath(
          home,
          join(
            home,
            "imported-projects",
            "restore-" + restoreId + "-" + archiveHash.slice(0, 12),
          ),
        )
      : await projectRoot(home, selected);
    const claimed = records.find(
      (row) => portableKey(row.path) === portableKey(root),
    );
    if (
      roots.has(portableKey(root)) ||
      (claimed &&
        (options.mode === "new" ||
          (full && existing && claimed.id !== restoreId)))
    )
      throw invalidBackup("Multiple project identities claim " + root);
    if (
      (await exists(root)) &&
      (options.mode === "new" || options.mode === "fresh" || deferred) &&
      (await exists(await safePath(root, projectContextHome(root))))
    )
      throw invalidBackup(
        "Choose a destination without existing Anything2Context project data: " +
          root,
      );
    if (
      !deferred &&
      (await exists(await safePath(root, projectContextHome(root)))) &&
      (await discoverProject(root, home)) !== root
    )
      throw invalidBackup("Choose a valid project destination: " + root);
    if (
      !deferred &&
      options.mode !== "new" &&
      existing &&
      existing.path !== root &&
      !claimed &&
      (await discoverProject(existing.path, home).catch(() => undefined)) ===
        existing.path
    )
      throw invalidBackup(
        "This project is already available at " + existing.path,
      );
    if (!full && !deferred && options.mode !== "new" && !claimed)
      throw invalidBackup(
        "Merge or replace requires a registered destination project.",
      );
    roots.add(portableKey(root));
    mappings.set(project.id, {
      source: project.originalPath,
      id: claimed?.id ?? restoreId,
      name: claimed?.name ?? project.name,
      root,
      deferred,
    });
    if (deferred)
      warnings.push("Registration deferred. Files will be stored in " + root);
    else if (!claimed) {
      const row = { id: restoreId, name: project.name, path: root };
      if (existing && options.mode !== "new")
        records.splice(records.indexOf(existing), 1, row);
      else if (
        records.some((entry) => portableKey(entry.id) === portableKey(row.id))
      )
        throw invalidBackup("Project identity already exists: " + row.id);
      else records.push(row);
    }
  }

  const changes: Change[] = [];
  const targets = new Set<string>();
  let beforeBytes = 0;
  async function change(
    label: string,
    root: string,
    name: string,
    after: Data | undefined,
    kind: "file" | "dependency" | "registry" | "remove" = "file",
    configuration = false,
  ) {
    const target = portableKey(join(root, name));
    if (targets.has(target)) {
      if (kind === "remove") return;
      throw invalidBackup("Restore paths collide: " + label);
    }
    if (changes.length > maxArchiveFiles * 2) throw tooLarge();
    targets.add(target);
    await checkDestination(root, name);
    const before = await readBackupFile(root, name);
    const legacy =
      after && configuration && !before
        ? {
            name: legacyYamlPath(name),
            before: await readBackupFile(root, legacyYamlPath(name)),
          }
        : undefined;
    const current = before ?? legacy?.before;
    beforeBytes += current?.bytes.length ?? 0;
    if (beforeBytes > maxArchiveBytes) throw tooLarge();
    if (!before && !after && kind !== "registry") return;
    let action: Action;
    if (
      current &&
      kind !== "registry" &&
      destinationHasCredential(before ? name : legacy!.name, current.bytes)
    ) {
      warnings.push(
        "Destination file with possible credentials will be kept: " + label,
      );
      action = "keep";
    } else if (
      after &&
      sameBytes(before, hashBackupBytes(after.bytes)) &&
      (process.platform === "win32" ||
        (before!.mode & 0o111) === (after.mode & 0o111))
    ) {
      action = "skip";
    } else if (!after) {
      action = "delete";
    } else if (!current) {
      action = "create";
    } else if (kind === "dependency") {
      warnings.push(
        "Existing shared dependency differs and will be kept: " + label,
      );
      action = "keep";
    } else if (kind === "registry" || options.mode === "replace") {
      action = before ? "update" : "create";
    } else {
      const choice = options.conflicts?.[label];
      action =
        choice === "replace"
          ? before
            ? "update"
            : "create"
          : choice === "keep"
            ? "keep"
            : "conflict";
    }
    changes.push({ label, root, name, before, legacy, after, action });
  }

  for (const entry of manifest.files) {
    const file = archiveFile(entry.path, reviewedIds, manifest.backup_type);
    const category = backupFileCategory(file);
    const project = file.project && mappings.get(file.project);
    const canonical = canonicalPortablePath(file.scope, file.name);
    const configuration = canonical.endsWith(".toml") && category !== "skills";
    const source = files.get(entry.path)!;
    let bytes = source;
    if (canonical !== file.name) {
      try {
        const converted = convertYamlConfiguration(
          decodeMarkdown(source),
          canonical,
        );
        bytes = Buffer.from(converted);
      } catch {
        throw invalidBackup("Could not convert configuration in " + entry.path);
      }
      if (destinationHasCredential(canonical, bytes))
        throw invalidBackup("Possible credential in " + entry.path);
    }
    if (!file.project && file.name.startsWith("skills/"))
      await writableManagedRoot(home);
    if (project && category === "instructions") {
      if (options.includeInstructions === false) continue;
      const path = canonical.slice(".native-instructions/".length);
      await (await instructionStore(home, project.root)).check(path);
      await change(entry.path, project.root, path, archiveData(bytes, 0o600, entry.mtime));
    } else if (project && category === "enhancement-history") {
      const name = "ai-history-" + project.id + ".json";
      const data = JSON.parse(decodeMarkdown(bytes)) as {
        entries: { projectId: string }[];
      };
      const history =
        project.id === file.project
          ? bytes
          : Buffer.from(
              JSON.stringify({
                ...data,
                entries: data.entries.map((event) => ({
                  ...event,
                  projectId: project.id,
                })),
              }),
            );
      if (project.deferred)
        await change(
          entry.path,
          project.root,
          contextBasename(projectContextHome(project.root)) +
            "/enhancement-history.json",
          archiveData(history, 0o600, entry.mtime),
        );
      else
        await change(
          entry.path,
          home,
          name,
          archiveData(history, 0o600, entry.mtime),
        );
    } else
      await change(
        entry.path,
        project ? project.root : home,
        project
          ? pathInProject(project.root, canonical)
          : pathInHome(canonical),
        archiveData(bytes, 0o600 | entry.executable, entry.mtime),
        file.dependency ? "dependency" : "file",
        configuration,
      );
  }
  for (const path of [...manifest.directories].sort()) {
    const file = backupDirectory(
      archiveFile(path, reviewedIds, manifest.backup_type),
    );
    const project = file.project && mappings.get(file.project);
    const root = project ? project.root : home;
    const name = project
      ? pathInProject(project.root, file.name)
      : pathInHome(file.name);
    const target = portableKey(join(root, name));
    if (targets.has(target))
      throw invalidBackup("Restore paths collide: " + path);
    targets.add(target);
    await checkDestination(root, name);
    const present = await directoryPresent(root, name);
    changes.push({
      label: path,
      root,
      name,
      directory: true,
      action: present ? "skip" : "create",
    });
  }

  for (const [id, project] of mappings) {
    const name =
      contextBasename(projectContextHome(project.root)) + "/config.toml";
    if (
      !targets.has(portableKey(join(project.root, name))) &&
      !(await applicationFile(project.root, join(project.root, name)))
        .sourcePath
    )
      await change(
        "projects/" + id + "/config.toml",
        project.root,
        name,
        archiveData(
          Buffer.from(
            serializeToml({
              schema_version: 1,
              inherit_global: !legacy,
              settings: {},
              skills: {},
            }),
          ),
        ),
      );
  }

  if (options.mode === "replace") {
    const omissions = new Set(manifest.omitted_paths.map(portableKey));
    async function removeAbsent(
      root: string,
      scope: "global" | "project",
      prefix: string,
    ) {
      const candidates = await existingPortable(root, scope, true);
      const protectedSkills = new Set<string>();
      const managedSkills = new Set<string>();
      for (const name of candidates) {
        if (!/^skills\/[^/]+\/SKILL\.md$/.test(name)) continue;
        const file = await readBackupFile(
          root,
          scope === "project" ? pathInProject(root, name) : name,
        );
        if (!file) continue;
        managedSkills.add(name.split("/")[1]!);
        try {
          if (
            skillResourceHasSecret(file.bytes) ||
            (manifest.schema_version === 1 &&
              legacyPrivateMarkdown(decodeMarkdown(file.bytes)))
          )
            protectedSkills.add(name.split("/")[1]!);
        } catch {
          protectedSkills.add(name.split("/")[1]!);
        }
      }
      for (const name of candidates) {
        const dest = scope === "project" ? pathInProject(root, name) : name;
        const canonical = canonicalPortablePath(scope, name);
        const canonicalDest =
          scope === "project" ? pathInProject(root, canonical) : canonical;
        if (
          targets.has(portableKey(join(root, canonicalDest))) &&
          name !== canonical
        ) {
          // A restored TOML file supersedes legacy input. Keep its original YAML.
          if (
            changes.some(
              (row) =>
                row.root === root && row.name === canonicalDest && row.after,
            )
          )
            continue;
        }
        if (targets.has(portableKey(join(root, dest)))) continue;
        const current = await readBackupFile(root, dest);
        if (!current) continue;
        const category = portableCategory(scope, name);
        const omitted = portableKey(prefix + name);
        const canonicalOmission = portableKey(prefix + canonical);
        const aliasOmission = portableKey(prefix + legacyYamlPath(canonical));
        if (canonical.endsWith(".toml") && category !== "skills") {
          const alias =
            name === canonical ? legacyYamlPath(canonicalDest) : canonicalDest;
          const counterpart = await readBackupFile(root, alias);
          if (counterpart && destinationHasCredential(alias, counterpart.bytes))
            continue;
        }
        const skillPackage =
          category === "skills"
            ? portableKey(prefix + name.split("/").slice(0, 2).join("/"))
            : "";
        if (
          [omitted, canonicalOmission, aliasOmission, skillPackage].some(
            (path) => omissions.has(path),
          )
        )
          continue;
        if (
          category === "skills" &&
          (!managedSkills.has(name.split("/")[1]!) ||
            protectedSkills.has(name.split("/")[1]!))
        )
          continue;
        if (category && manifest.schema_version === 1) {
          try {
            if (legacyPrivateBackupFile(category, current.bytes)) continue;
          } catch {
            continue;
          }
        }
        await change(prefix + name, root, dest, undefined, "remove");
      }
    }
    if (full && manifest.complete) {
      await removeAbsent(home, "global", "global/");
      for (const original of registry.projects) {
        if (
          [...mappings.values()].some((project) => project.id === original.id)
        )
          continue;
        if (
          (await discoverProject(original.path, home).catch(
            () => undefined,
          )) === original.path
        )
          await removeAbsent(
            original.path,
            "project",
            "projects/" + original.id + "/",
          );
        const index = records.findIndex((row) => row.id === original.id);
        if (
          index >= 0 &&
          !manifest.unavailable.some((row) => row.id === original.id)
        )
          records.splice(index, 1);
      }
    }
    for (const [id, project] of mappings)
      if (!project.deferred)
        await removeAbsent(project.root, "project", "projects/" + id + "/");
  }

  if (JSON.stringify(records) !== JSON.stringify(registry.projects))
    await change(
      "project-registry",
      home,
      "projects.toml",
      archiveData(
        Buffer.from(serializeToml({ schema_version: 2, projects: records })),
      ),
      "registry",
      true,
    );

  for (const dependency of manifest.dependencies) {
    if (dependency.status === "included") continue;
    if (
      !(await exists(
        await safePath(home, join(home, blockPath(dependency.pin))),
      ))
    )
      warnings.push(
        "Missing dependency for " + dependency.project + ": " + dependency.pin,
      );
  }
  const token = hashBackupBytes(
    JSON.stringify([
      archiveHash,
      options,
      registry,
      [...mappings],
      changes.map(({ label, root, name, action, before, legacy, after }) => [
        label,
        root,
        name,
        action,
        describe(before),
        legacy && [legacy.name, describe(legacy.before)],
        describe(after),
      ]),
    ]),
  );
  const writeCount = changes.filter(
    ({ action }) =>
      action === "create" || action === "update" || action === "delete",
  ).length;
  let remainingDiff = 512 * 1024;
  return {
    changes,
    view: {
      manifest,
      legacy,
      mappings: Object.fromEntries(mappings),
      warnings,
      token,
      writeCount,
      canApply: !changes.some((row) => row.action === "conflict"),
      files: changes.map(
        ({ label, root, name, action, before, legacy, after }) => {
          const previous = before ?? legacy?.before;
          let diff: string | undefined;
          if (
            (action === "update" ||
              action === "delete" ||
              action === "conflict" ||
              (action === "create" && legacy?.before)) &&
            previous &&
            remainingDiff > 0 &&
            previous.bytes.length + (after?.bytes.length ?? 0) <=
              Math.min(32 * 1024, remainingDiff)
          ) {
            try {
              remainingDiff -=
                previous.bytes.length + (after?.bytes.length ?? 0);
              diff = renderDiff(
                decodeMarkdown(previous.bytes),
                after ? decodeMarkdown(after.bytes) : "",
              ).slice(0, 32 * 1024);
            } catch {
              /* Binary files have a checksum and byte count in the review. */
            }
          }
          return {
            name: label,
            destination: join(root, name),
            action,
            before: describe(previous),
            after: describe(after),
            diff,
          };
        },
      ),
    },
  };
}

export async function previewRestore(
  home: string,
  archive: Uint8Array,
  options: RestoreOptions,
) {
  return (await planRestore(home, archive, options)).view;
}

async function saveJournal(snapshot: string, journal: Journal) {
  const data = JSON.stringify(journal);
  if (Buffer.byteLength(data) > maxBackupFileBytes) throw tooLarge();
  await writeFileAtomic(
    await safePath(snapshot, join(snapshot, "journal.json")),
    data,
    0o600,
  );
}

async function directoryPresent(root: string, name: string) {
  const path = await safePath(root, join(root, name));
  if (!(await exists(path))) return false;
  if (!(await lstat(path)).isDirectory())
    throw invalidBackup("A file occupies a restore directory: " + name);
  return true;
}

async function writeChange(
  root: string,
  name: string,
  after: Data | undefined,
  before: () => Promise<void>,
) {
  await checkDestination(root, name);
  const path = await safePath(root, join(root, name));
  if (!after) {
    await before();
    await unlink(path);
  } else {
    await writeFileAtomic(
      path,
      after.bytes,
      after.mode,
      before,
      after.mtime || undefined,
    );
  }
}

async function rollback(snapshot: string, journal: Journal) {
  for (const [index, entry] of [...journal.files.entries()].reverse()) {
    if (entry.directory) {
      if (await directoryPresent(entry.root, entry.name))
        await rmdir(await safePath(entry.root, join(entry.root, entry.name)));
      continue;
    }
    const current = await readBackupFile(entry.root, entry.name);
    if (sameRevision(current, entry.before)) continue;
    if (!sameBytes(current, entry.after?.sha256)) throw stale();
    const staged = entry.before
      ? await readBackupFile(snapshot, "before-" + index)
      : undefined;
    if (entry.before && (!staged || !sameBytes(staged, entry.before.sha256)))
      throw invalidBackup("Recovery copy failed verification.");
    const restore = staged && {
      ...staged,
      mode: entry.before!.mode,
      mtime: entry.before!.mtime,
    };
    await writeChange(entry.root, entry.name, restore, async () => {
      if (
        !sameRevision(
          await readBackupFile(entry.root, entry.name),
          describe(current),
        )
      )
        throw stale();
    });
  }
  journal.state = "rolled-back";
  await saveJournal(snapshot, journal);
}

async function recoveryFolder(home: string) {
  return safePath(home, join(home, "private", "restore"));
}

async function readJournal(snapshot: string): Promise<Journal | undefined> {
  const file = await readBackupFile(snapshot, "journal.json");
  if (!file) return undefined;
  const data = JSON.parse(file.bytes.toString("utf8")) as Journal;
  if (
    data.schema_version !== 1 ||
    !Array.isArray(data.files) ||
    !["pending", "committed", "rolled-back"].includes(data.state)
  )
    throw invalidBackup("Invalid local recovery journal.");
  return data;
}

export async function recoverRestore(home: string, id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id))
    throw invalidBackup("Invalid restore snapshot ID.");
  return withProjectRegistryLock(
    home,
    async () => {
      const root = await recoveryFolder(home);
      const snapshot = await safePath(root, join(root, id));
      const journal = await readJournal(snapshot);
      if (journal?.state !== "pending")
        throw invalidBackup("No interrupted restore with that snapshot ID.");
      await rollback(snapshot, journal);
      return { snapshot: id, recovered: true };
    },
    true,
  );
}

export async function applyRestore(
  home: string,
  archive: Uint8Array,
  options: RestoreOptions,
  token: string,
) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw invalidBackup("A reviewed restore token is required.");
  return withProjectRegistryLock(home, async () => {
    const root = await recoveryFolder(home);
    if (await exists(root)) {
      for (const entry of await readdir(root, { withFileTypes: true }))
        if (
          entry.isDirectory() &&
          /^[a-f0-9-]{36}$/.test(entry.name) &&
          (await readJournal(await safePath(root, join(root, entry.name))))
            ?.state === "pending"
        )
          throw invalidBackup(
            "Recover interrupted restore " +
              entry.name +
              " before applying another archive.",
          );
    }
    const { changes, view } = await planRestore(home, archive, options);
    if (token !== view.token) throw stale();
    if (!view.canApply)
      throw invalidBackup("Resolve the restore conflicts and review again.");
    const writes = changes.filter(
      ({ action }) =>
        action === "create" || action === "update" || action === "delete",
    );
    if (!writes.length)
      return { written: 0, snapshot: undefined, warnings: view.warnings };
    const id = randomUUID();
    const snapshot = await safePath(root, join(root, id));
    await mkdir(snapshot, { recursive: true, mode: 0o700 });
    await restrictPrivateDirectory(snapshot);
    const journal: Journal = { schema_version: 1, state: "pending", files: [] };
    for (const [index, entry] of writes.entries()) {
      if (entry.before)
        await writeFileAtomic(
          join(snapshot, "before-" + index),
          entry.before.bytes,
          0o600,
        );
      if (entry.after)
        await writeFileAtomic(
          join(snapshot, "after-" + index),
          entry.after.bytes,
          0o600,
        );
      journal.files.push({
        root: entry.root,
        name: entry.name,
        before: describe(entry.before),
        after: describe(entry.after),
        directory: entry.directory,
      });
    }
    await saveJournal(snapshot, journal);
    const attempted: SnapshotFile[] = [];
    try {
      for (const [index, entry] of writes.entries()) {
        const planned = journal.files[index]!;
        if (entry.directory) {
          await checkDestination(entry.root, entry.name);
          const path = await safePath(entry.root, join(entry.root, entry.name));
          await mkdir(dirname(path), { recursive: true, mode: 0o700 });
          if (await directoryPresent(entry.root, entry.name)) throw stale();
          await mkdir(path, { mode: 0o700 });
          attempted.push(planned);
          continue;
        }
        const staged = entry.after
          ? await readBackupFile(snapshot, "after-" + index)
          : undefined;
        if (!sameBytes(staged, planned.after?.sha256))
          throw invalidBackup("Staged file failed verification.");
        await writeChange(
          entry.root,
          entry.name,
          staged && { ...entry.after!, bytes: staged.bytes },
          async () => {
            if (
              entry.legacy &&
              !sameRevision(
                await readBackupFile(entry.root, entry.legacy.name),
                describe(entry.legacy.before),
              )
            )
              throw stale();
            if (
              !sameRevision(
                await readBackupFile(entry.root, entry.name),
                planned.before,
              )
            )
              throw stale();
            attempted.push(planned);
          },
        );
        if (
          !sameBytes(
            await readBackupFile(entry.root, entry.name),
            planned.after?.sha256,
          )
        )
          throw invalidBackup(
            "Restored file failed verification: " + entry.label,
          );
      }
      journal.state = "committed";
      await saveJournal(snapshot, journal);
    } catch (error) {
      // Keep original journal indices for staged copies, even if only a prefix was attempted.
      journal.state = "pending";
      journal.files = attempted;
      try {
        await rollback(snapshot, journal);
      } catch {
        throw invalidBackup(
          "Restore stopped. Recovery data retained in snapshot " + id + ".",
        );
      }
      throw error;
    }
    return { written: writes.length, snapshot: id, warnings: view.warnings };
  });
}
