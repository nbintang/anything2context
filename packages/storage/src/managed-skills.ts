import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import {
  isPrivateMarkdown,
  parseConfiguration,
  parseSkill,
  parseYaml,
  serializeYaml,
  setSkillProperty,
  skillNamePattern,
} from "@anything2context/core";
import {
  canonicalLocalPath,
  ContextStoreError,
  decodeMarkdown,
  exists,
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
  maxArchiveBytes,
  maxArchiveFiles,
  safePath,
  writeFileAtomic,
} from "./files.js";
import {
  encodeSkillText,
  readPackageResources,
  resourceRevision,
  skillResourceHasSecret,
} from "./project-skills.js";
import { globalSkillDirectory, globalSkillManifests } from "./workspace.js";

export const managedDigest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export const managedError = (message: string) =>
  new ContextStoreError(422, message);
export const managedStale = () =>
  new ContextStoreError(412, "Package changed. Review the latest version.");
const fold = (name: string) => name.normalize("NFC").toLowerCase();
const limit = 512 * 1024;
const textExtension =
  /\.(md|markdown|txt|json|ya?ml|toml|[cm]?js|tsx?|jsx|py|sh|ps1|bat|css|html|xml|ini|csv|rs|go|rb)$/i;
export type SkillResources = Awaited<ReturnType<typeof readPackageResources>>;
type SkillFile = SkillResources["files"][number];

export interface ManagedOrganization {
  id?: string;
  category?: string;
  tags?: string[];
  favorite?: boolean;
  added?: string;
  origin?: {
    type: "local" | "zip" | "folder" | "github" | "agent-source" | "custom-source";
    sourceId?: string;
    agentIds?: string[];
    source?: string;
    path?: string;
    ref?: string;
    commit?: string;
    digest?: string;
    packageLicense?: string | null;
    repositoryLicense?: string | null;
  };
}

export function managedName(name: string) {
  if (
    name.length > 64 ||
    !skillNamePattern.test(name) ||
    isUnsafeArchiveSegment(name) ||
    isExcludedArchiveSegment(name)
  )
    throw managedError(
      "Use a lowercase skill name with letters, digits, and single hyphens.",
    );
  return name;
}

export function managedRelative(path: string) {
  const parts = path.split("/");
  if (
    parts.length > 64 ||
    parts.some(
      (part) => isUnsafeArchiveSegment(part) || isExcludedArchiveSegment(part),
    )
  )
    throw managedError("Choose a safe path inside this package.");
  return path;
}

export function skillText(file?: SkillFile) {
  if (!file || file.bytes.length > limit || !textExtension.test(file.path))
    return;
  try {
    const text = decodeMarkdown(file.bytes);
    if (!text.includes("\0")) return text;
  } catch {
    return undefined;
  }
}

export function validateManagedPackage(
  name: string,
  resources: SkillResources,
  scan = true,
) {
  const issues: {
    severity: "error" | "warning";
    code: string;
    message: string;
    file: string;
    package: string;
  }[] = [];
  function issue(
    severity: "error" | "warning",
    code: string,
    message: string,
    file: string,
  ) {
    issues.push({ severity, code, message, file, package: name });
  }
  const manifest = resources.files.find((file) => file.path === "SKILL.md");
  let skill;
  try {
    managedName(name);
    const text = skillText(manifest);
    if (text === undefined)
      throw new Error(
        "SKILL.md is missing or is not supported UTF-8 text up to 512 KiB.",
      );
    skill = parseSkill(text, name + "/SKILL.md", "global");
    if (skill.name !== name)
      throw new Error("SKILL.md name must match the package directory.");
  } catch (error) {
    issue("error", "manifest", (error as Error).message, "SKILL.md");
  }
  for (const path of [
    ...resources.directories,
    ...resources.files.map((file) => file.path),
  ]) {
    try {
      managedRelative(path);
    } catch {
      issue("error", "path", "Unsafe or excluded package resource.", path);
    }
  }
  if (scan) {
    for (const file of resources.files) {
      if (skillResourceHasSecret(file.bytes))
        issue(
          "error",
          "secret",
          "Possible secret in a package resource.",
          file.path,
        );
      else if (
        textExtension.test(file.path) &&
        file.bytes.length <= limit &&
        skillText(file) === undefined
      )
        issue(
          "warning",
          "encoding",
          "This file cannot be edited as text.",
          file.path,
        );
    }
  }
  if (skill && scan) {
    const paths = new Set([
      ...resources.directories,
      ...resources.files.map((file) => file.path),
    ]);
    for (const match of skill.body.matchAll(
      /\]\((\.?\/?(?:references|assets|scripts|templates)\/[^\s)#]+)\)/g,
    )) {
      const path = match[1]!.replace(/^\.\//, "");
      if (!paths.has(path))
        issue(
          "warning",
          "reference",
          "Missing local resource: " + path,
          "SKILL.md",
        );
    }
  }
  const status = issues.some((entry) => entry.severity === "error")
    ? "invalid"
    : issues.length
      ? "warning"
      : scan
        ? "valid"
        : "not validated";
  return { skill, issues, status };
}

export async function managedRoot(home: string) {
  return safePath(home, join(home, "skills"));
}

export async function writableManagedRoot(home: string) {
  const root = await managedRoot(home);
  const external = await globalSkillDirectory(home);
  const inside = (base: string, path: string) => {
    const rel = relative(base, path);
    return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
  };
  if (
    external &&
    relative(root, external) !== "" &&
    (inside(root, external) || inside(external, root))
  )
    throw managedError("The configured skill source overlaps managed storage.");
  return root;
}

export async function managedLock<T>(
  home: string,
  run: (root: string) => Promise<T>,
) {
  const root = await writableManagedRoot(home);
  await mkdir(home, { recursive: true });
  const lock = await safePath(home, join(home, "managed-skills.lock"));
  await writeFile(lock, "", { flag: "wx", mode: 0o600 }).catch((error) => {
    if (error.code === "EEXIST") throw managedStale();
    throw error;
  });
  try {
    await mkdir(root, { recursive: true });
    return await run(root);
  } finally {
    await unlink(lock);
  }
}

export async function managedPackagePath(
  root: string,
  name: string,
  present = true,
) {
  if (isUnsafeArchiveSegment(name) || isExcludedArchiveSegment(name))
    throw managedError("Invalid package directory.");
  const entries = await readdir(root).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const matches = entries.filter((item) => fold(item) === fold(name));
  if (present && !matches.includes(name))
    throw new ContextStoreError(404, "Package is missing.");
  if (present && matches.length > 1)
    throw managedError(
      "Package names conflict on case-insensitive filesystems.",
    );
  if (!present && matches.length)
    throw managedError("A package with that name already exists.");
  return safePath(root, join(root, name));
}

async function organizationPath(home: string, name: string) {
  managedRelative(name);
  if (name.includes("/")) throw managedError("Invalid package directory.");
  return safePath(home, join(home, "managed-skill-metadata", name + ".yaml"));
}

export async function managedOrganization(home: string, name: string) {
  const path = await organizationPath(home, name);
  const source = await readFile(path, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  const previous = source
    ? (parseYaml(source) as ManagedOrganization & { schema_version: number })
    : undefined;
  if (previous && previous.schema_version !== 1)
    throw managedError("Unsupported managed metadata version.");
  return { ...previous, id: previous?.id ?? managedDigest("managed:" + name) };
}

export async function putManagedOrganization(
  home: string,
  name: string,
  metadata: ManagedOrganization,
) {
  await writeFileAtomic(
    await organizationPath(home, name),
    serializeYaml({ ...metadata, schema_version: 1 }),
    0o600,
  );
}

export async function inventoryManagedSkills(
  home: string,
  cached = new Map<
    string,
    {
      fingerprint: string;
      validation: ReturnType<typeof validateManagedPackage>;
    }
  >(),
) {
  const root = await managedRoot(home);
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  if (entries.length > maxArchiveFiles)
    throw managedError("Too many entries in the managed skills directory.");
  const names = new Map<string, number>();
  for (const entry of entries)
    names.set(fold(entry.name), (names.get(fold(entry.name)) ?? 0) + 1);
  const current = new Set(entries.map((entry) => entry.name));
  for (const name of cached.keys()) if (!current.has(name)) cached.delete(name);
  const rows = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const name = entry.name;
    const row = { id: managedDigest("managed:" + name), name, directory: name };
    try {
      if (
        isUnsafeArchiveSegment(name) ||
        isExcludedArchiveSegment(name) ||
        names.get(fold(name)) !== 1
      )
        throw managedError("Unsafe or conflicting package directory.");
      const folder = await safePath(root, join(root, name));
      const files: SkillResources["files"] = [];
      const directories: string[] = [];
      let bytes = 0;
      let modified = 0;
      const stats: string[] = [];
      async function walk(current: string, prefix = "") {
        const names = new Set<string>();
        for (const child of await readdir(current)) {
          const path = managedRelative(prefix + child);
          if (names.has(fold(child)))
            throw managedError("Conflicting file spelling: " + path);
          names.add(fold(child));
          const full = await safePath(folder, join(folder, path));
          const stat = await lstat(full, { bigint: true });
          modified = Math.max(modified, Number(stat.mtimeMs));
          stats.push(
            JSON.stringify([
              path,
              String(stat.size),
              String(stat.mtimeNs),
              String(stat.ctimeNs),
              String(stat.mode),
            ]),
          );
          if (stats.length > maxArchiveFiles * 2 || bytes > maxArchiveBytes)
            throw managedError("Package exceeds inventory limits.");
          if (stat.isDirectory()) {
            directories.push(path);
            await walk(full, path + "/");
          } else if (stat.isFile()) {
            bytes += Number(stat.size);
            if (files.length >= maxArchiveFiles || bytes > maxArchiveBytes)
              throw managedError("Package exceeds inventory limits.");
            const data =
              path === "SKILL.md" && stat.size <= limit
                ? await readFile(full)
                : Buffer.alloc(0);
            files.push({ path, bytes: data, mode: Number(stat.mode & 0o777n) });
          } else throw managedError("Unsupported package resource: " + path);
        }
      }
      await walk(folder);
      const fingerprint = managedDigest(JSON.stringify(stats.sort()));
      const prior = cached.get(name);
      const validation =
        prior?.fingerprint === fingerprint
          ? prior.validation
          : validateManagedPackage(name, { files, directories }, false);
      if (prior && prior.fingerprint !== fingerprint) cached.delete(name);
      const metadata = await managedOrganization(home, name);
      rows.push({
        ...row,
        ...metadata,
        status: validation.status,
        issues: validation.issues,
        description: validation.skill?.description,
        version: validation.skill?.metadata.version,
        license: validation.skill?.metadata.license,
        fingerprint,
        bytes,
        fileCount: files.length,
        classification: files.some((file) => file.path === "SKILL.md")
          ? files.length > 1 || directories.length
            ? "package"
            : "standalone"
          : "unsupported",
        modified: modified ? new Date(modified).toISOString() : undefined,
      });
    } catch (error) {
      rows.push({
        ...row,
        status: "invalid",
        issues: [
          {
            severity: "error",
            code: "inventory",
            message: (error as Error).message,
            package: name,
          },
        ],
      });
    }
  }
  return rows;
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
  const text = skillText(file);
  const validation = validateManagedPackage(name, resources);
  const canManageFolders = await access(folder, constants.W_OK).then(() => true, () => false);
  const writable = text !== undefined && canManageFolders &&
    await access(join(folder, path), constants.W_OK).then(() => true, () => false);
  return {
    name,
    path: name,
    file: path,
    source: "My Skills",
    absolutePath: join(folder, path),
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
    openableFiles: resources.files.filter((item) => skillText(item) !== undefined).map((item) => item.path),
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
  const config = await readFile(
    await safePath(home, join(home, "config.yaml")),
    "utf8",
  ).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  const activation = parseConfiguration(config ?? undefined).skills[name];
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

export async function stageManagedPackage(
  home: string,
  root: string,
  name: string,
  resources: SkillResources,
  replace?: string,
  publishMetadata?: () => Promise<void>,
) {
  const target = replace
    ? await managedPackagePath(root, name)
    : await managedPackagePath(root, name, false);
  const stage = await safePath(
    home,
    join(home, "managed-skill-recovery", randomUUID()),
  );
  const incoming = join(stage, "incoming");
  const original = join(stage, "original");
  await mkdir(incoming, { recursive: true, mode: 0o700 });
  let moved = false;
  let reserved = false;
  const published: string[] = [];
  try {
    for (const path of resources.directories)
      await mkdir(join(incoming, managedRelative(path)), { recursive: true });
    for (const file of resources.files) {
      const path = join(incoming, managedRelative(file.path));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.bytes, { flag: "wx", mode: file.mode });
    }
    if (replace) {
      if (
        resourceRevision(
          await readPackageResources(root, name, { files: 0, bytes: 0 }),
        ) !== replace
      )
        throw managedStale();
      await rename(await safePath(root, target), original);
      moved = true;
    }
    await mkdir(await managedPackagePath(root, name, false));
    reserved = true;
    for (const directory of resources.directories)
      await mkdir(await safePath(target, join(target, directory)), {
        recursive: true,
      });
    const files = [...resources.files].sort(
      (a, b) => Number(a.path === "SKILL.md") - Number(b.path === "SKILL.md"),
    );
    for (const file of files) {
      const path = await safePath(target, join(target, file.path));
      await writeFile(path, file.bytes, { flag: "wx", mode: file.mode });
      published.push(path);
    }
    await publishMetadata?.();
  } catch (error) {
    if (reserved) {
      for (const path of published.reverse())
        await unlink(await safePath(target, path));
      for (const directory of [...resources.directories].sort(
        (a, b) => b.length - a.length,
      ))
        await rmdir(await safePath(target, join(target, directory))).catch(
          () => undefined,
        );
      await rmdir(target).catch(() => undefined);
    }
    if (moved && !(await exists(target))) await rename(original, target);
    await rm(incoming, { recursive: true, force: true });
    await rmdir(stage).catch(() => undefined);
    throw error;
  }
  await rm(incoming, { recursive: true, force: true });
  if (!moved) await rmdir(stage);
}

export function renameManagedResources(
  resources: SkillResources,
  name: string,
) {
  return {
    ...resources,
    files: resources.files.map((file) =>
      file.path === "SKILL.md"
        ? {
            ...file,
            bytes: encodeSkillText(
              setSkillProperty(decodeMarkdown(file.bytes), "name", name),
              file,
            ),
          }
        : file,
    ),
  };
}

export function exportableManagedPackage(resources: SkillResources) {
  try {
    return resources.files.every(
      (file) =>
        !skillResourceHasSecret(file.bytes) &&
        (!/\.(md|markdown)$/i.test(file.path) ||
          !isPrivateMarkdown(decodeMarkdown(file.bytes))),
    );
  } catch {
    return false;
  }
}

export function physicalPackageKey(path: string) {
  return process.platform === "win32" ? path.toLowerCase() : path;
}

export async function inventoryConfiguredSkills(
  home: string,
  projectPackages: string[] = [],
) {
  const root = await globalSkillDirectory(home);
  if (!root) return [];
  const canonicalRoot = await canonicalLocalPath(root);
  const managed = await canonicalLocalPath(await managedRoot(home));
  if (relative(managed, canonicalRoot) === "") return [];

  const projectPaths =
    process.platform === "win32"
      ? await Promise.all(
          projectPackages.map((path) =>
            canonicalLocalPath(path).catch(() => path),
          ),
        )
      : projectPackages;
  const seen = new Set(projectPaths.map(physicalPackageKey));
  const rows = [];
  for (const manifest of await globalSkillManifests(root)) {
    const folder = dirname(manifest);
    const relativeFolder = relative(root, folder);
    const canonicalFolder = join(canonicalRoot, relativeFolder);
    const managedPath = relative(managed, canonicalFolder);
    const managedPackage =
      managedPath &&
      !managedPath.includes(sep) &&
      managedPath !== ".." &&
      !isAbsolute(managedPath);
    const key = physicalPackageKey(canonicalFolder);
    if (managedPackage || seen.has(key)) continue;
    seen.add(key);
    const path = relativeFolder.split(sep).join("/");
    const row = {
      // Preview IDs use the configured path spelling.
      id: "external:" + managedDigest(physicalPackageKey(folder)),
      external: true,
      name: folder.split(sep).at(-1)!,
      origin: { type: "configured", source: "Configured source", path },
    };
    try {
      const file = await safePath(root, manifest);
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > limit)
        throw managedError("SKILL.md exceeds the preview limit.");
      const skill = parseSkill(
        decodeMarkdown(await readFile(file)),
        path,
        "global",
      );
      rows.push({
        ...row,
        name: skill.name,
        description: skill.description,
        version: skill.metadata.version,
        status: "not validated",
        issues: [],
      });
    } catch (error) {
      rows.push({
        ...row,
        status: "invalid",
        issues: [{ message: (error as Error).message }],
      });
    }
  }
  return rows;
}

export async function previewConfiguredSkill(home: string, id: string) {
  const root = await globalSkillDirectory(home);
  if (root) {
    for (const manifest of await globalSkillManifests(root)) {
      if (
        "external:" + managedDigest(physicalPackageKey(dirname(manifest))) !==
        id
      )
        continue;
      const file = await safePath(root, manifest);
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > limit)
        throw managedError("SKILL.md exceeds the preview limit.");
      return { text: decodeMarkdown(await readFile(file)) };
    }
  }
  throw new ContextStoreError(404, "Configured skill is missing.");
}
