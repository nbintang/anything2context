import { contextDirectory, legacyContextDirectory, projectContextHome } from "./context-home.js";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  open,
  opendir,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import {
  classifySkills,
  selectSkillSources,
  type SkillSourceSelection,
  object,
  parseSkill,
  parseYaml,
  parseConfiguration,
  resolveSkills,
  renderDiff,
  setSkillProperty,
  skillNamePattern as skillName,
  scanSecrets,
  serializeYaml,
  type SkillImportConflict,
  type SkillImportResolution,
  type SkillImportResult,
} from "@anything2context/core";
import {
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

export const canonicalSkillSource = ".agents/skills";
const privateSkillRoot = ".agents/private";
const sourceRegistry = new Map([
  [canonicalSkillSource, "Shared"],
  [".claude/skills", "Claude"],
  [".cursor/skills", "Cursor"],
  [".gemini/skills", "Gemini"],
  [".codex/skills", "Codex"],
  [".github/skills", "GitHub"],
  [".opencode/skills", "OpenCode"],
  [".windsurf/skills", "Windsurf"],
]);
export const builtinSkillSources = [...sourceRegistry.keys()];
export const nestedSkillPaths = ["skills", ".agents/skills", "context/skills"];
export const legacySkillSources = [contextDirectory, legacyContextDirectory].flatMap(
  (folder) => nestedSkillPaths.map((path) => folder + "/" + path),
);
const policyPath = (project: string) => join(projectContextHome(project), "skill-sources.yaml");
const key = (name: string) => name.normalize("NFC").toLowerCase();
const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const invalid = (message: string) => new ContextStoreError(422, message);
const stale = () =>
  new ContextStoreError(
    412,
    "Skills changed. Review a fresh preview before applying.",
  );

interface Policy extends SkillSourceSelection {
  custom: string[];
}
interface Request extends Policy {
  consolidate: boolean;
  choices: Record<string, string>;
  renames: Record<string, string>;
}
interface Resource {
  path: string;
  bytes: Buffer;
  mode: number;
  modified?: number;
}
interface Package {
  path: string;
  source: string;
  skill: ReturnType<typeof parseSkill>;
  files: Resource[];
  directories: string[];
  hash: string;
}

function list(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > 2000 ||
    value.some((item) => typeof item !== "string" || !item || item.length > 512)
  )
    throw invalid("Expected a list of relative paths.");
  return [...new Set<string>(value)].sort(order);
}

function mapping(value: unknown) {
  const entries = Object.entries(object(value ?? {})).sort(([a], [b]) =>
    order(a, b),
  );
  if (
    entries.length > 2000 ||
    entries.some(([, entry]) => typeof entry !== "string" || entry.length > 512)
  )
    throw invalid("Invalid skill conflict choices.");
  return Object.fromEntries(entries) as Record<string, string>;
}

function customPath(path: string) {
  if (
    path
      .split("/")
      .some(
        (segment) =>
          isUnsafeArchiveSegment(segment) ||
          isExcludedArchiveSegment(segment) ||
          [contextDirectory, legacyContextDirectory].includes(key(segment)) ||
          (key(segment) === ".agents" && path !== canonicalSkillSource),
      )
  )
    throw invalid(`Unsafe skill source: ${path}`);
  return path;
}

function parsePolicy(input: Record<string, unknown>): Policy {
  const { mode } = input;
  if (mode !== "single" && mode !== "merge" && mode !== "skip")
    throw invalid("Choose a skill source mode.");
  const custom = (list(input.custom) ?? []).map(customPath);
  const sources = list(input.sources);
  const packages = list(input.packages);
  if (mode === "single" && sources?.length !== 1)
    throw invalid("Select exactly one source.");
  return { mode, custom, sources, packages };
}

async function settings(project: string) {
  const path = await safePath(project, policyPath(project));
  const source = (await exists(path)) ? await readFile(path, "utf8") : "";
  if (!source) return { path, source, policy: undefined };
  const parsed = object(parseYaml(source));
  if (parsed.schema_version !== 1)
    throw invalid("Unsupported skill source schema_version.");
  return {
    path,
    source,
    policy: parsePolicy(parsed),
    provenance: object(parsed.provenance ?? {}),
  };
}

export async function readPackageResources(
  project: string,
  path: string,
  budget: { bytes: number; files: number },
  external?: { metadataOnly: boolean },
) {
  const files: Resource[] = [];
  const directories: string[] = [];
  const packagePath = join(project, path);

  async function walk(parent: string, prefix = "") {
    const safe = await safePath(project, parent);
    const entries = external ? [] : await readdir(safe, { withFileTypes: true });
    if (external) {
      for await (const entry of await opendir(safe)) {
        if (entries.length >= maxArchiveFiles)
          throw invalid("Skill package directory has too many entries.");
        entries.push(entry);
      }
    }
    const names = new Set<string>();
    for (const entry of entries.sort((a, b) => order(a.name, b.name))) {
      const rel = prefix + entry.name;
      if (
        rel.split("/").length > 64 ||
        isUnsafeArchiveSegment(entry.name) ||
        (external && isExcludedArchiveSegment(entry.name)) ||
        names.has(key(entry.name))
      )
        throw invalid(`Unsafe or conflicting skill resource: ${path}/${rel}`);
      names.add(key(entry.name));
      const full = await safePath(project, join(parent, entry.name));
      if (entry.isDirectory()) {
        if (external && await exists(join(full, "SKILL.md"))) continue;
        if (directories.length >= maxArchiveFiles)
          throw invalid("Skill package has too many directories.");
        directories.push(rel);
        await walk(full, rel + "/");
      } else if (entry.isFile()) {
        const before = await lstat(full, { bigint: true });
        if (
          !before.isFile() ||
          (external && before.nlink !== 1n) ||
          (external && rel === "SKILL.md" && before.size > 512n * 1024n) ||
          ++budget.files > maxArchiveFiles ||
          before.size > maxArchiveBytes - budget.bytes
        )
          throw invalid("Skill scan exceeds 5,000 files or 64 MiB.");
        if (external?.metadataOnly && rel !== "SKILL.md") {
          budget.bytes += Number(before.size);
          files.push({
            path: rel,
            bytes: Buffer.alloc(0),
            mode: Number(before.mode & 0o777n),
            modified: Number(before.mtimeMs),
          });
          continue;
        }
        const handle = await open(
          full,
          constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) |
            (external ? (constants.O_NONBLOCK ?? 0) : 0),
        );
        try {
          const opened = await handle.stat({ bigint: true });
          if (
            !opened.isFile() ||
            opened.ino !== before.ino ||
            opened.dev !== before.dev ||
            (external && opened.nlink !== 1n) ||
            opened.size !== before.size
          )
            throw stale();
          const bytes = Buffer.alloc(Number(opened.size));
          const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
          const after = await handle.stat({ bigint: true });
          if (
            bytesRead !== bytes.length ||
            after.mtimeNs !== opened.mtimeNs ||
            after.size !== opened.size
          )
            throw stale();
          // Recheck the path after reading, including all ancestors.
          const current = await lstat(await safePath(project, full), {
            bigint: true,
          });
          if (current.ino !== opened.ino || current.dev !== opened.dev || current.mtimeNs !== opened.mtimeNs ||
              (external && current.nlink !== 1n))
            throw stale();
          budget.bytes += bytes.length;
          files.push({
            path: rel,
            bytes,
            mode: Number(opened.mode & 0o777n),
            modified: Number(opened.mtimeMs),
          });
        } finally {
          await handle.close();
        }
      } else {
        throw invalid(`Unsupported skill resource: ${path}/${rel}`);
      }
    }
  }

  await walk(packagePath);
  return { files, directories };
}

class SkillManifestError extends ContextStoreError {
  constructor(message: string) {
    super(422, message);
  }
}

async function readPackage(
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
    throw new SkillManifestError(`Missing, oversized, or unreadable SKILL.md: ${path}`);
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
    throw new SkillManifestError(`Skill identity has no safe destination: ${path}`);
  const hash = digest(
    JSON.stringify([
      directories,
      files.map((file) => [file.path, digest(file.bytes), file.mode & 0o111]),
    ]),
  );
  return { path, source, skill, files, directories, hash } satisfies Package;
}

async function inventory(
  project: string,
  custom: string[],
  includeLegacy = false,
  selectedSources?: readonly string[],
) {
  const sources = new Map(sourceRegistry);
  for (const path of custom)
    if (!sources.has(path)) sources.set(path, "Custom");
  if (includeLegacy)
    for (const path of legacySkillSources.filter((path) => path.startsWith(basename(projectContextHome(project)) + "/")))
      sources.set(path, "Legacy Anything2Context");
  const packages: Package[] = [];
  const detected: { path: string; agent: string; error?: string }[] = [];
  const errors: { path: string; source: string; error: string; manifest: boolean }[] = [];
  const destinationNames: string[] = [];
  const budget = { files: 0, bytes: 0 };
  for (const [source, agent] of sources) {
    if (selectedSources && !selectedSources.includes(source)) continue;
    try {
      const folder = await safePath(project, join(project, source));
      if (!(await exists(folder))) continue;
      const entries = await readdir(folder, { withFileTypes: true });
      detected.push({ path: source, agent });
      if (source === canonicalSkillSource)
        destinationNames.push(
          ...entries.map((entry) => entry.name).sort(order),
        );
      for (const entry of entries.sort((a, b) => order(a.name, b.name))) {
        const path = source + "/" + entry.name;
        try {
          if (entry.isSymbolicLink())
            throw invalid(`Linked skill package: ${path}`);
          if (!entry.isDirectory() || isExcludedArchiveSegment(entry.name))
            continue;
          if (isUnsafeArchiveSegment(entry.name))
            throw invalid(`Unsafe package name: ${path}`);
          const folder = await safePath(project, join(project, path));
          if (!(await exists(join(folder, "SKILL.md")))) continue;
          packages.push(await readPackage(project, source, path, budget));
        } catch (error) {
          errors.push({
            path,
            source,
            manifest: error instanceof SkillManifestError,
            error:
              error instanceof ContextStoreError
                ? error.message
                : "Could not read or validate SKILL.md and its resources.",
          });
        }
      }
    } catch {
      detected.push({
        path: source,
        agent,
        error: "Source is inaccessible or is a symbolic link.",
      });
    }
  }
  return { packages, detected, errors, destinationNames };
}

function describe(packages: Package[]) {
  const states = classifySkills(
    packages.map((item) => ({
      name: item.skill.name,
      hash: item.hash,
      present: item.source === canonicalSkillSource,
    })),
  );
  return packages.map((item, index) => ({
    path: item.path,
    source: item.source,
    name: item.skill.name,
    description: item.skill.description,
    tags: Array.isArray(item.skill.metadata.tags)
      ? item.skill.metadata.tags.filter(
          (tag): tag is string => typeof tag === "string",
        )
      : [],
    modified: item.files.find((file) => file.path === "SKILL.md")?.modified,
    version: item.skill.metadata.version,
    status: states[index]!,
    files: item.files.map((file) => file.path),
    destination: canonicalSkillSource + "/" + item.skill.name,
  }));
}

export async function scanProjectSkills(project: string, additional?: unknown) {
  const state = await settings(project);
  const custom = [
    ...new Set([
      ...(state.policy?.custom ?? []),
      ...(list(additional) ?? []).map(customPath),
    ]),
  ];
  const result = await inventory(project, custom);
  return {
    policy: state.policy,
    sources: result.detected,
    skills: describe(result.packages),
    invalid: result.errors.map(({ path, source, error }) => ({ path, source, error })),
  };
}

function identicalGroups(packages: Package[]) {
  const groups = new Map<string, Package[]>();
  for (const item of packages) {
    const name = item.skill.name;
    const group = groups.get(name) ?? [];
    group.push(item);
    groups.set(name, group);
  }
  return groups;
}

async function selectedPackages(project: string) {
  const { policy } = await settings(project);
  if (policy?.mode === "skip") return [];
  const result = await inventory(
    project,
    policy?.custom ?? [],
    !policy,
    policy ? policy.sources : [canonicalSkillSource, ...legacySkillSources],
  );
  return selectInventoryPackages(result, policy);
}

function selectInventoryPackages(
  result: Awaited<ReturnType<typeof inventory>>,
  policy?: Policy,
) {
  const packages = policy
    ? selectSkillSources(result.packages, policy)
    : result.packages.filter(
        (item) =>
          item.source === canonicalSkillSource ||
          (!result.detected.some(
            (source) => source.path === canonicalSkillSource,
          ) &&
            legacySkillSources.includes(item.source)),
      );
  return [...identicalGroups(packages).values()].flatMap((group) =>
    group.every((item) => item.hash === group[0]!.hash) ? [group[0]!] : [],
  );
}

export async function projectSkills(project: string) {
  return (await selectedPackages(project)).map((item) => item.skill);
}

const maxSkillTextBytes = 512 * 1024;
const editableSkillFile =
  /\.(?:md|markdown|txt|json|ya?ml|toml|js|ts|py|sh|ps1|bat|css|html|xml|ini|csv|rs|go|rb)$/i;
type SourceSettings = Awaited<ReturnType<typeof settings>>;

function knownOrigins(value: unknown): { source: string }[] {
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        typeof entry?.source === "string" ? [{ source: entry.source }] : [],
      )
    : [];
}

function writableSource(source: string, state: SourceSettings) {
  return (
    source === canonicalSkillSource ||
    state.policy?.sources?.includes(source) === true
  );
}

function skillLocation(path: string, state: SourceSettings) {
  const source = path.slice(0, path.lastIndexOf("/"));
  const name = path.slice(source.length + 1);
  if (
    ![
      ...builtinSkillSources,
      ...legacySkillSources,
      ...(state.policy?.custom ?? []),
    ].includes(source) ||
    isUnsafeArchiveSegment(name) ||
    isExcludedArchiveSegment(name)
  )
    throw new ContextStoreError(
      404,
      "Skill package not found in this project.",
    );
  return { source, name };
}

async function configSource(project: string) {
  const path = await safePath(
    project,
    join(projectContextHome(project), "config.yaml"),
  );
  return (await exists(path)) ? await readFile(path, "utf8") : undefined;
}

function manifestIssue(path: string, name: string, text: string) {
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

function restrictedResource(file: Resource) {
  return file.path.split("/").some(isExcludedArchiveSegment) ||
    skillResourceHasSecret(file.bytes);
}

async function inspectSkill(project: string, path: string) {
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
  const { files, directories } = await readPackageResources(project, path, {
    files: 0,
    bytes: 0,
  }).catch((error: unknown) => {
    if (error instanceof ContextStoreError) throw error;
    throw invalid(
      "Could not open the package resources. Check permissions and remove symbolic links or junctions.",
    );
  });
  return { state, source, name, folder, files, directories };
}

export function resourceRevision(item: { files: Resource[]; directories: string[] }) {
  return digest(
    JSON.stringify([
      item.directories,
      item.files.map((file) => [file.path, digest(file.bytes), file.mode]),
    ]),
  );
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
      parts.some((part) => !part || isUnsafeArchiveSegment(part) || isExcludedArchiveSegment(part))
    )
      throw invalid("Enter a safe path relative to the skill folder.");
    return parts.join("/");
  }

  async function prepare() {
    const item = await inspectSkill(project, path);
    if (!writableSource(item.source, item.state))
      throw invalid("This skill source is read only.");
    const source = operation === "folder" || operation === "file" ? undefined : validatePath(from);
    const destination = operation === "remove" ? undefined : validatePath(to);
    const paths = [...item.directories, ...item.files.map((file) => file.path)];
    const copiedFile = operation === "copy" ? item.files.find((file) => file.path === source) : undefined;
    if (source && (source === "SKILL.md" || !paths.includes(source)))
      throw invalid("Choose an existing resource other than SKILL.md.");
    if (operation === "copy" && !copiedFile)
      throw invalid("Choose an existing supporting file.");
    if ((operation === "file" || copiedFile) &&
        (item.files.length >= maxArchiveFiles ||
          item.files.reduce((bytes, file) => bytes + file.bytes.length, copiedFile?.bytes.length ?? 0) > maxArchiveBytes))
      throw invalid("Skill package resource limit exceeded.");
    const affected = source
      ? paths.filter((entry) => entry === source || entry.startsWith(source + "/"))
      : [destination!];
    if (destination) {
      const parent = destination.split("/").slice(0, -1).join("/");
      if (
        (parent && !item.directories.includes(parent)) ||
        key(destination) === key("SKILL.md") ||
        paths.some((entry) => key(entry) === key(destination)) ||
        (source && (destination.startsWith(source + "/") ||
          affected.some((entry) => (destination + entry.slice(source.length)).split("/").length > 64)))
      )
        throw invalid("Choose an unused path in an existing folder outside the moved folder.");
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
      token: digest(JSON.stringify([path, operation, source, destination, revision])),
    };
  }

  if (approval === undefined) {
    const plan = await prepare();
    return { token: plan.token, affected: plan.affected };
  }
  return withManagerLock(project, async () => {
    const plan = await prepare();
    if (approval !== plan.token) throw stale();
    const destination = plan.destination &&
      await safePath(project, join(plan.folder, plan.destination));
    if (destination && await exists(destination)) throw stale();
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
        const trash = await safePath(project, join(project, privateSkillRoot, "skill-trash"));
        await mkdir(trash, { recursive: true, mode: 0o700 });
        const batch = await mkdtemp(join(trash, "resource-"));
        const recovery = join(batch, "resource");
        const original = join(batch, "original-path.txt");
        try {
          await writeFile(original, path + "/" + plan.source + "\n", { flag: "wx", mode: 0o600 });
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

export async function changeSkillPackage(
  project: string,
  path: string,
  operation: "rename" | "trash",
  name: string | undefined,
  token?: string,
) {
  async function prepare() {
    const item = await inspectSkill(project, path);
    const manifest = item.files.find((file) => file.path === "SKILL.md");
    if (!manifest || !writableSource(item.source, item.state))
      throw invalid("Choose a writable skill package.");
    const configuration = await configSource(project);
    const config = parseConfiguration(configuration);
    let identity = item.name;
    try {
      identity = parseSkill(
        decodeMarkdown(manifest.bytes),
        path,
        "project",
      ).name;
    } catch {
      /* An invalid package can still be moved to trash. */
    }
    const rule = config.skills[identity];
    if (
      (operation === "rename" && rule) ||
      (operation === "trash" && rule?.enabled)
    )
      throw invalid(
        operation === "rename"
          ? "Remove the skill's activation entry from Skill Configuration before renaming it."
          : "Deactivate the skill before moving it to trash.",
      );
    if (item.state.policy?.packages?.includes(path))
      throw invalid(
        "Remove the package from the explicit selection in Manage Sources first.",
      );
    let copy: Package | undefined;
    let destination: string | undefined;
    if (operation === "rename") {
      if (
        !name ||
        name === item.name ||
        name.length > 64 ||
        !skillName.test(name) ||
        isUnsafeArchiveSegment(name) ||
        isExcludedArchiveSegment(name)
      )
        throw invalid("Choose a new lowercase skill identity.");
      const result = await inventory(
        project,
        item.state.policy?.custom ?? [],
        !item.state.policy,
      );
      if (
        result.packages.some((pkg) => pkg.skill.name === name) ||
        (await readdir(dirname(item.folder))).some(
          (entry) => key(entry) === key(name),
        )
      )
        throw invalid("The new skill identity or destination already exists.");
      const original = await readPackage(project, item.source, path, {
        bytes: 0,
        files: 0,
      });
      if (resourceRevision(original) !== resourceRevision(item)) throw stale();
      copy = renamePackage(original, name);
      checkResources(copy);
      destination = item.source + "/" + name;
    }
    return {
      item,
      copy,
      destination,
      preview: {
        path,
        destination,
        files: item.files.map((file) => file.path),
        token: digest(
          JSON.stringify([
            path,
            destination,
            operation,
            configuration,
            item.state.source,
            resourceRevision(item),
          ]),
        ),
      },
    };
  }
  if (token === undefined) return (await prepare()).preview;
  return withManagerLock(project, async () => {
    const plan = await prepare();
    if (plan.preview.token !== token) throw stale();
    const trash = await safePath(
      project,
      join(project, privateSkillRoot, "skill-trash"),
    );
    await mkdir(trash, { recursive: true, mode: 0o700 });
    const batch = await mkdtemp(join(trash, "package-"));
    if (plan.copy && plan.destination)
      await writePackage(project, plan.destination, plan.copy);
    try {
      const latest = await inspectSkill(project, path);
      if (resourceRevision(latest) !== resourceRevision(plan.item))
        throw stale();
      const previous = await safePath(project, plan.item.folder);
      await rename(previous, join(batch, plan.item.name));
    } catch (failure) {
      if (plan.destination)
        throw invalid(
          `The copy exists at ${plan.destination}. The original could not be moved to trash.`,
        );
      throw failure;
    }
    if (
      plan.item.state.policy &&
      plan.item.state.provenance &&
      Object.hasOwn(plan.item.state.provenance, path)
    ) {
      const provenance = { ...plan.item.state.provenance };
      if (plan.destination) provenance[plan.destination] = provenance[path];
      delete provenance[path];
      await writeFileAtomic(
        plan.item.state.path,
        serializeYaml({
          schema_version: 1,
          ...plan.item.state.policy,
          provenance,
        }),
        0o600,
      );
    }
    return { ...plan.preview, trashPath: join(batch, plan.item.name) };
  });
}

function textResource(file?: Resource) {
  if (!file || file.bytes.length > maxSkillTextBytes) return;
  try {
    return decodeMarkdown(file.bytes);
  } catch {
    return;
  }
}

function textEncoding(file: Resource) {
  if (file.bytes[0] === 255 && file.bytes[1] === 254) return "UTF-16 LE";
  if (file.bytes[0] === 254 && file.bytes[1] === 255) return "UTF-16 BE";
  return file.bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]))
    ? "UTF-8 BOM"
    : "UTF-8";
}

export function encodeSkillText(text: string, file: Resource) {
  switch (textEncoding(file)) {
    case "UTF-16 LE":
      return Buffer.from("\uFEFF" + text, "utf16le");
    case "UTF-16 BE":
      return Buffer.from("\uFEFF" + text, "utf16le").swap16();
    case "UTF-8 BOM":
      return Buffer.from("\uFEFF" + text);
    default:
      return Buffer.from(text);
  }
}

export async function manageProjectSkills(project: string) {
  const state = await settings(project);
  const result = await inventory(
    project,
    state.policy?.custom ?? [],
    !state.policy,
  );
  const { packages, detected, errors } = result;
  const selected = new Set(
    selectInventoryPackages(result, state.policy).map((item) => item.path),
  );
  const activation = parseConfiguration(await configSource(project)).skills;
  return {
    policy: state.policy,
    sources: [
      ...detected,
      ...(state.policy?.sources ?? [])
        .filter((path) => !detected.some((source) => source.path === path))
        .map((path) => ({
          path,
          agent: "Configured",
          error: "Selected source is missing.",
        })),
    ],
    consolidatedSources: [
      ...new Set(
        packages
          .filter((item) => item.source === canonicalSkillSource)
          .flatMap((item) =>
            knownOrigins(state.provenance?.[item.path]).map(({ source }) =>
              source.slice(0, source.lastIndexOf("/")),
            ),
          )
          .filter((source) => source && source !== canonicalSkillSource),
      ),
    ].sort(order),
    destinations: [
      canonicalSkillSource,
      ...detected
        .filter(
          (item) =>
            !item.error &&
            item.path !== canonicalSkillSource &&
            writableSource(item.path, state),
        )
        .map((item) => item.path),
    ],
    skills: describe(packages).map((item, index) => {
      const pkg = packages[index]!;
      const rule = activation[item.name];
      const issues: string[] = [];
      const diagnostics: string[] = [];
      if (item.name !== basename(item.path))
        issues.unshift("SKILL.md name must match its directory.");
      if (item.status === "conflicting")
        diagnostics.push("Different packages use this skill identity.");
      if (rule?.enabled && rule.version && rule.version !== item.version)
        diagnostics.push("The package does not match the activated version pin.");
      return {
        ...item,
        issues,
        diagnostics,
        active:
          selected.has(item.path) &&
          rule?.enabled === true &&
          (!rule.version || rule.version === item.version),
        canActivate: selected.has(item.path) && !issues.length &&
          !diagnostics.length && !pkg.files.some(restrictedResource),
      };
    }),
    invalid: errors.filter(({ manifest }) => manifest),
    unavailable: errors.filter(({ manifest }) => !manifest),
  };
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
  const text = editableSkillFile.test(filePath) ? textResource(file) : undefined;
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
  const canManageFolders = writableSource(item.source, item.state) &&
    await access(item.folder, constants.W_OK).then(() => true, () => false);
  const selected = (await selectedPackages(project)).some(
    (pkg) => pkg.path === path,
  );
  const rule = parseConfiguration(await configSource(project)).skills[
    item.name
  ];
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
    canActivate: selected && !issues.length && !diagnostics.length &&
      !item.files.some(restrictedResource),
    files: item.files.map((file) => file.path),
    openableFiles: item.files.filter((file) =>
      editableSkillFile.test(file.path) && textResource(file) !== undefined,
    ).map((file) => file.path),
    directories: item.directories,
    provenance: knownOrigins(item.state.provenance?.[path]),
  };
}

async function withManagerLock<T>(project: string, run: () => Promise<T>) {
  const lock = await safePath(project, policyPath(project) + ".lock");
  await writeFile(lock, "", { flag: "wx" }).catch((error) => {
    if (error.code === "EEXIST") throw stale();
    throw error;
  });
  try {
    return await run();
  } finally {
    await unlink(lock);
  }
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
    const rule = parseConfiguration(await configSource(project)).skills[
      item.name
    ];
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

export async function createProjectSkill(
  project: string,
  source: string,
  name: string,
  description: string,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    if (
      !writableSource(source, state) ||
      ![...builtinSkillSources, ...(state.policy?.custom ?? [])].includes(
        source,
      )
    )
      throw invalid("Choose an explicitly selected project source.");
    if (
      !skillName.test(name) ||
      name.length > 64 ||
      isUnsafeArchiveSegment(name) ||
      isExcludedArchiveSegment(name) ||
      !description.trim()
    )
      throw invalid("Enter a unique lowercase skill name and a description.");
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    if (result.packages.some((item) => item.skill.name === name))
      throw invalid("That skill identity already exists.");
    const parent = await safePath(project, join(project, source));
    if (source === canonicalSkillSource)
      await mkdir(parent, { recursive: true });
    if ((await readdir(parent)).some((entry) => key(entry) === key(name)))
      throw invalid("The destination already exists.");
    const path = source + "/" + name;
    const text = `---\n${serializeYaml({ name, description: description.trim() })}---\n\n# ${name.replaceAll("-", " ")}\n\n## Instructions\n\nDescribe the workflow for this skill.\n`;
    if (scanSecrets(text).length)
      throw invalid("Remove possible secrets from the skill description.");
    const packagePath = await safePath(project, join(project, path));
    await mkdir(packagePath);
    try {
      await writeFile(
        await safePath(project, join(packagePath, "SKILL.md")),
        text,
        { flag: "wx", mode: 0o600 },
      );
    } catch (error) {
      await rmdir(packagePath).catch(() => undefined);
      throw error;
    }
    return { path };
  });
}

async function writableCanonicalDirectory(project: string) {
  const parent = await safePath(project, join(project, canonicalSkillSource));
  await mkdir(parent, { recursive: true });
  return new Set((await readdir(parent)).map(key));
}

export async function copyManagedSkill(
  project: string,
  path: string,
  name: string,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    const { source } = skillLocation(path, state);
    const item = await readPackage(project, source, path, {
      files: 0,
      bytes: 0,
    });
    const destination = canonicalSkillSource + "/" + name;
    if (
      path === destination ||
      !skillName.test(name) ||
      name.length > 64 ||
      isUnsafeArchiveSegment(name) ||
      isExcludedArchiveSegment(name)
    )
      throw invalid("Choose a safe destination skill identity.");
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    if (
      result.packages.some(
        (candidate) => candidate.path !== path && candidate.skill.name === name,
      ) ||
      (await writableCanonicalDirectory(project)).has(key(name))
    )
      throw invalid(
        "That skill identity or destination already exists. Choose a distinct name.",
      );
    const copy = name === item.skill.name ? item : renamePackage(item, name);
    checkResources(copy);
    await writePackage(project, destination, copy);
    const policy = state.policy ?? {
      mode: "single",
      sources: [canonicalSkillSource],
      custom: [],
    };
    await writeFileAtomic(
      state.path,
      serializeYaml({
        schema_version: 1,
        ...policy,
        provenance: {
          ...state.provenance,
          [destination]: [
            {
              source: path,
              version: item.skill.metadata.version,
              hash: item.hash,
            },
          ],
        },
      }),
      0o600,
    );
    return { path: destination };
  });
}

function duplicateImportName(name: string, reserved: Set<string>) {
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? "-copy" : `-copy-${number}`;
    const candidate =
      name.slice(0, 64 - suffix.length).replace(/-+$/, "") + suffix;
    if (reserved.has(key(candidate))) continue;
    reserved.add(key(candidate));
    return candidate;
  }
}

function reviewImportedReplacement(previous: Package, incoming: Package) {
  const previousManifest = previous.files.find(
    (file) => file.path === "SKILL.md",
  )!;
  const incomingManifest = incoming.files.find(
    (file) => file.path === "SKILL.md",
  )!;
  if (
    previousManifest.bytes.length + incomingManifest.bytes.length > 64 * 1024 ||
    skillResourceHasSecret(previousManifest.bytes)
  )
    throw invalid(
      "The existing manifest cannot be safely previewed. Add a duplicate to continue.",
    );
  const oldFiles = new Map(previous.files.map((file) => [file.path, file]));
  const newFiles = new Map(incoming.files.map((file) => [file.path, file]));
  const files: NonNullable<SkillImportConflict["replacement"]>["files"] = [];
  for (const path of [
    ...new Set([...oldFiles.keys(), ...newFiles.keys()]),
  ].sort(order)) {
    const oldFile = oldFiles.get(path);
    const newFile = newFiles.get(path);
    if (!oldFile) files.push({ path, status: "added" });
    else if (!newFile) files.push({ path, status: "removed" });
    else if (
      oldFile.mode !== newFile.mode ||
      !oldFile.bytes.equals(newFile.bytes)
    )
      files.push({ path, status: "changed" });
  }
  return {
    path: previous.path,
    manifestDiff: renderDiff(
      decodeMarkdown(previousManifest.bytes),
      decodeMarkdown(incomingManifest.bytes),
    ),
    files,
  };
}

async function replaceImportedSkill(
  project: string,
  previous: Package,
  incoming: Package,
) {
  const target = await safePath(project, join(project, previous.path));
  const backupRoot = await safePath(
    project,
    join(project, privateSkillRoot, "skill-backups"),
  );
  await mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const backup = await mkdtemp(join(backupRoot, "replaced-"));
  const staged = join(backup, "incoming");
  const previousPath = join(backup, "original");
  try {
    await writePackage(project, relative(project, staged), incoming);
    const current = await readPackage(project, previous.source, previous.path, {
      files: 0,
      bytes: 0,
    });
    if (resourceRevision(current) !== resourceRevision(previous)) throw stale();
    const siblings = async () =>
      (await readdir(dirname(await safePath(project, target)))).filter(
        (name) => key(name) === key(basename(target)),
      );
    const existing = await siblings();
    if (existing.length !== 1 || existing[0] !== basename(target))
      throw stale();
    await rename(target, previousPath);
    try {
      if ((await siblings()).length) throw stale();
      await rename(await safePath(project, staged), target);
    } catch (error) {
      try {
        if ((await siblings()).length) throw stale();
        await rename(previousPath, target);
      } catch {
        throw invalid(
          `Could not restore ${previous.path}. Its backup is at ${previousPath}.`,
        );
      }
      throw error;
    }
  } finally {
    await rm(staged, { recursive: true, force: true });
    await rmdir(backup).catch(() => undefined);
  }
}

export async function installSkillArchivePackages(
  project: string,
  readArchive: () => {
    files: Map<string, Uint8Array>;
    modes: Map<string, number>;
    directories: string[];
  },
  review?: { resolution: SkillImportResolution; token: string },
): Promise<SkillImportResult> {
  return withManagerLock(project, async () => {
    const archive = readArchive();
    const state = await settings(project);
    const result = await inventory(
      project,
      state.policy?.custom ?? [],
      !state.policy,
    );
    const groups = new Map<
      string,
      { files: Resource[]; directories: string[] }
    >();
    for (const [path, bytes] of archive.files) {
      const parts = path.split("/");
      const destination = parts.slice(0, 3).join("/");
      const group = groups.get(destination) ?? { files: [], directories: [] };
      group.files.push({
        path: parts.slice(3).join("/"),
        bytes: Buffer.from(bytes),
        mode: 0o600 | (archive.modes.get(path) ?? 0),
      });
      groups.set(destination, group);
    }
    for (const directory of archive.directories) {
      const parts = directory.slice(0, -1).split("/");
      const group = groups.get(parts.slice(0, 3).join("/"));
      if (group && parts.length > 3)
        group.directories.push(parts.slice(3).join("/"));
    }
    const occupied = new Map<string, string[]>();
    for (const name of result.destinationNames) {
      const paths = occupied.get(key(name)) ?? [];
      paths.push(canonicalSkillSource + "/" + name);
      occupied.set(key(name), paths);
    }
    const known = new Map<string, Package[]>();
    for (const item of result.packages) {
      const name = key(item.skill.name);
      const matches = known.get(name) ?? [];
      matches.push(item);
      known.set(name, matches);
    }
    const packages = Array.from(groups, ([path, entry]) => {
      const name = basename(path);
      const manifest = entry.files.find((file) => file.path === "SKILL.md")!;
      const text = decodeMarkdown(manifest.bytes);
      const issue = manifestIssue(path, name, text);
      if (issue) throw invalid(issue);
      return {
        path,
        ...entry,
        hash: resourceRevision(entry),
        source: canonicalSkillSource,
        skill: parseSkill(text, path + "/SKILL.md", "project"),
      };
    });
    const configuration = await configSource(project);
    let activation;
    try {
      activation = parseConfiguration(configuration).skills;
    } catch {
      // Imports that do not replace a skill can still proceed.
    }
    const invalidPaths = new Map<string, string[]>();
    for (const { path } of result.errors) {
      const name = key(basename(path));
      invalidPaths.set(name, [...(invalidPaths.get(name) ?? []), path]);
    }
    const reserved = new Set([
      ...occupied.keys(),
      ...known.keys(),
      ...invalidPaths.keys(),
      ...packages.map((item) => key(item.skill.name)),
      ...Object.keys(activation ?? {}).map(key),
    ]);
    const conflicts: SkillImportConflict[] = [];
    const replacements = new Map<string, Package>();
    const duplicates = new Map<string, string>();
    const conflictRevisions = [];
    const unrecognizedBudget = { files: 0, bytes: 0 };
    for (const pkg of packages) {
      const name = pkg.skill.name;
      const matches = known.get(key(name)) ?? [];
      const occupiedPaths = occupied.get(key(name)) ?? [];
      const unreadable = invalidPaths.get(key(name)) ?? [];
      if (!matches.length && !occupiedPaths.length && !unreadable.length)
        continue;
      const existingPaths = [
        ...new Set([
          ...matches.map((item) => item.path),
          ...unreadable,
          ...occupiedPaths,
        ]),
      ].sort(order);
      const duplicateName = duplicateImportName(name, reserved);
      duplicates.set(pkg.path, duplicateName);
      const conflict: SkillImportConflict = {
        name,
        existingPaths,
        duplicatePath: canonicalSkillSource + "/" + duplicateName,
      };
      const previous = matches[0];
      try {
        if (existingPaths.length !== 1)
          throw invalid("Multiple matches prevent an unambiguous overwrite.");
        if (!previous || basename(previous.path) !== name)
          throw invalid(
            "The existing path is not a valid target for this skill.",
          );
        const target = join(project, previous.path);
        if (
          !writableSource(previous.source, state) ||
          !(await Promise.all([
            access(target, constants.W_OK),
            access(dirname(target), constants.W_OK),
          ]).then(
            () => true,
            () => false,
          ))
        )
          throw invalid("The existing package is read-only.");
        if (!activation)
          throw invalid(
            "Fix the project skill configuration before overwriting.",
          );
        const rule = activation[name];
        if (
          rule?.enabled &&
          rule.version &&
          rule.version !== pkg.skill.metadata.version
        )
          throw invalid(
            "The incoming skill does not match the activated version pin.",
          );
        conflict.replacement = reviewImportedReplacement(previous, pkg);
        replacements.set(pkg.path, previous);
      } catch (error) {
        if (!(error instanceof ContextStoreError)) throw error;
        conflict.overwriteBlocked = error.message;
      }
      conflicts.push(conflict);
      const revisions = new Map(
        matches.map((item) => [item.path, resourceRevision(item)]),
      );
      for (const path of existingPaths) {
        if (revisions.has(path)) continue;
        const target = join(project, path);
        // Inspect occupied entries without following a link at the package path.
        const stat = await lstat(
          join(await safePath(project, dirname(target)), basename(target)),
          { bigint: true },
        ).catch((error) => {
          if (error.code === "ENOENT") throw stale();
          throw error;
        });
        const resources = stat.isDirectory()
          ? await readPackageResources(project, path, unrecognizedBudget).catch(
              () => undefined,
            )
          : undefined;
        revisions.set(
          path,
          JSON.stringify([
            String(stat.ino),
            String(stat.ctimeNs),
            resources && resourceRevision(resources),
          ]),
        );
      }
      conflictRevisions.push([pkg.path, [...revisions]]);
    }
    const token = digest(
      JSON.stringify([
        project,
        state.source,
        configuration,
        packages.map(({ path, hash }) => [path, hash]),
        conflictRevisions,
        conflicts,
      ]),
    );
    if (review && (review.token !== token || !conflicts.length)) throw stale();
    if (conflicts.length && !review) return { conflicts, token };
    if (
      review?.resolution === "overwrite" &&
      replacements.size !== conflicts.length
    )
      throw invalid(
        "Some packages cannot be overwritten. Add duplicates to continue.",
      );
    const copies = packages.map((pkg) => {
      const duplicate = duplicates.get(pkg.path);
      if (review?.resolution === "duplicate" && duplicate) {
        const path = canonicalSkillSource + "/" + duplicate;
        const copy = renameSkillManifest(pkg, duplicate);
        checkResources(copy);
        return { item: copy, path };
      }
      const previous = replacements.get(pkg.path);
      return { item: pkg, path: previous?.path ?? pkg.path, previous };
    });
    if (copies.some((copy) => !copy.previous)) {
      const destination = await writableCanonicalDirectory(project);
      if (
        copies.some(
          (copy) => !copy.previous && destination.has(key(basename(copy.path))),
        )
      )
        throw stale();
    }
    const applied: string[] = [];
    try {
      for (const copy of copies) {
        if (copy.previous) {
          if ((await configSource(project)) !== configuration) throw stale();
          await replaceImportedSkill(project, copy.previous, copy.item);
        } else await writePackage(project, copy.path, copy.item);
        applied.push(copy.path);
      }
    } catch (error) {
      if (!applied.length && error instanceof ContextStoreError) throw error;
      throw invalid(
        `Import interrupted. Completed: ${applied.join(", ") || "none"}. ${(error as Error).message}`,
      );
    }
    return { imported: applied };
  });
}

export async function changeManagedSkillActivation(
  project: string,
  path: string,
  enabled: boolean,
  persist: (name: string, source: string) => Promise<void>,
) {
  return withManagerLock(project, async () => {
    const state = await settings(project);
    const { name } = skillLocation(path, state);
    const selected = await selectedPackages(project);
    const item = selected.find((item) => item.path === path);
    const identity = item?.skill.name ?? name;
    const source = (await configSource(project)) ?? "schema_version: 1\n";
    const config = parseConfiguration(source);
    if (
      enabled &&
      (!item ||
        manifestIssue(
          path,
          name,
          decodeMarkdown(
            item.files.find((file) => file.path === "SKILL.md")!.bytes,
          ),
        ))
    )
      throw invalid(
        "Select a valid, unambiguous package in Manage Sources first.",
      );
    if (enabled && item) {
      checkResources(item);
      try {
        resolveSkills([item.skill], {
          [identity]: { ...config.skills[identity], enabled: true },
        });
      } catch (error) {
        throw invalid((error as Error).message);
      }
    }
    if (enabled || config.skills[identity]?.enabled)
      await persist(identity, source);
    return (config.skills[identity]?.enabled === true) !== enabled
      ? identity
      : undefined;
  });
}

export function skillResourceHasSecret(bytes: Uint8Array) {
  let source: string;
  try {
    source = decodeMarkdown(bytes);
  } catch {
    // Scan printable runs in binary assets as well as regular text.
    source = Buffer.from(bytes)
      .toString("latin1")
      // oxlint-disable-next-line eslint/no-control-regex
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\xff]+/g, "\n");
  }
  return scanSecrets(source).length > 0;
}

function checkResources(item: Package) {
  if (
    item.files.some(restrictedResource)
  )
    throw invalid(
      `Possible secret or excluded resource in skill: ${item.path}`,
    );
}

function renameSkillManifest(item: Package, name: string): Package {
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

function renamePackage(item: Package, name: string): Package {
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

async function prepare(project: string, input: unknown, legacy = false) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw invalid("Provide a skill source selection.");
  const raw = object(input);
  const request: Request = {
    ...parsePolicy(raw),
    consolidate: raw.consolidate === true,
    choices: mapping(raw.choices),
    renames: mapping(raw.renames),
  };
  if (request.mode === "skip" && request.consolidate)
    throw invalid("Skip mode has nothing to consolidate.");
  const state = await settings(project);
  const result = await inventory(project, request.custom, legacy);
  if (
    request.sources?.some(
      (path) => !result.detected.some((source) => source.path === path),
    )
  )
    throw invalid("One or more selected sources are unavailable.");
  if (
    request.consolidate &&
    result.detected.some(
      (source) => source.path === canonicalSkillSource && source.error,
    )
  )
    throw invalid("The canonical skills destination is unavailable.");
  const selected = selectSkillSources(result.packages, request);
  if (
    request.packages?.some(
      (path) => !selected.some((item) => item.path === path),
    )
  )
    throw invalid("One or more selected skill packages are unavailable.");
  const destinations = result.packages.filter(
    (item) => item.source === canonicalSkillSource,
  );
  const groups = identicalGroups(
    request.consolidate
      ? [...new Set([...destinations, ...selected])]
      : selected,
  );
  const conflicts: { name: string; candidates: string[]; existing?: string }[] =
    [];
  const copies: {
    item: Package;
    destination: string;
    previous?: Package;
    origins: Package[];
  }[] = [];
  const kept: Package[] = [];
  let pinConsolidated = false;
  const removedNames = new Set<string>();
  const reserved = new Set(result.destinationNames.map(key));

  function add(
    item: Package,
    name: string,
    origins: Package[],
    previous?: Package,
  ) {
    const folder = previous ? basename(previous.path) : name;
    if (!previous && reserved.has(key(folder)))
      throw invalid(
        `Destination already exists: ${canonicalSkillSource}/${folder}`,
      );
    if (
      (!previous && !skillName.test(folder)) ||
      isUnsafeArchiveSegment(folder)
    )
      throw invalid(`Unsafe destination name: ${folder}`);
    reserved.add(key(folder));
    checkResources(item);
    copies.push({
      item,
      destination: canonicalSkillSource + "/" + folder,
      previous,
      origins,
    });
  }

  for (const [name, group] of groups) {
    const existing = group.filter(
      (item) => item.source === canonicalSkillSource,
    );
    const candidates = group.filter(
      (item) => !Object.hasOwn(request.renames, item.path),
    );
    const hasConflict =
      existing.length > 1 ||
      new Set(candidates.map((item) => item.hash)).size > 1;
    const choice = Object.hasOwn(request.choices, name)
      ? request.choices[name]
      : undefined;
    if (hasConflict && !choice) {
      conflicts.push({
        name,
        candidates: group.map((item) => item.path),
        existing: existing[0]?.path,
      });
      continue;
    }
    if (choice === "skip") {
      pinConsolidated = true;
      continue;
    }
    const chosen =
      choice === "keep"
        ? existing[0]
        : choice
          ? candidates.find((item) => item.path === choice)
          : candidates[0];
    if (!chosen && (choice || candidates.length))
      throw invalid(`Choose a valid version of ${name}.`);
    if (chosen) {
      if (existing.length > 1) {
        if (!existing.includes(chosen))
          throw invalid(
            `Select an existing destination for ${name}, or rename the incoming package.`,
          );
        pinConsolidated = true;
      }
      kept.push(chosen);
      if (request.consolidate && chosen.source !== canonicalSkillSource)
        add(
          chosen,
          name,
          group.filter((item) => item.hash === chosen.hash),
          existing[0],
        );
    }
    for (const item of group) {
      if (!Object.hasOwn(request.renames, item.path)) continue;
      if (!request.consolidate || existing.includes(item))
        throw invalid(
          "Only incoming packages can get a new identity during consolidation.",
        );
      const next = request.renames[item.path]!;
      if (groups.has(next) || removedNames.has(next))
        throw invalid(`Skill identity already exists: ${next}`);
      removedNames.add(next);
      add(renamePackage(item, next), next, [item]);
    }
  }

  const policy: Policy =
    legacy && state.policy
      ? state.policy
      : request.consolidate
        ? {
            mode: "single",
            custom: request.custom,
            sources: [canonicalSkillSource],
            packages: pinConsolidated
              ? [
                  ...kept
                    .filter((item) => item.source === canonicalSkillSource)
                    .map((item) => item.path),
                  ...copies.map((item) => item.destination),
                ]
              : undefined,
          }
        : {
            mode: request.mode,
            custom: request.custom,
            sources: request.sources,
            packages:
              request.mode !== "skip" &&
              (request.packages || Object.keys(request.choices).length)
                ? kept.map((item) => item.path)
                : undefined,
          };
  const provenance = { ...state.provenance };
  const unchanged = request.consolidate
    ? kept
        .filter((item) => item.source === canonicalSkillSource)
        .map((item) => ({
          destination: item.path,
          origins: groups
            .get(item.skill.name)!
            .filter((origin) => origin.hash === item.hash),
        }))
    : [];
  for (const { destination, origins } of [...unchanged, ...copies]) {
    const prior =
      Array.isArray(provenance[destination]) &&
      !copies.some((item) => item.destination === destination)
        ? (provenance[destination] as {
            source: string;
            version?: unknown;
            hash: string;
          }[])
        : [];
    provenance[destination] = [
      ...new Map(
        [
          ...prior,
          ...origins.map((item) => ({
            source: item.path,
            version: item.skill.metadata.version,
            hash: item.hash,
          })),
        ].map((entry) => [entry.source, entry]),
      ).values(),
    ];
  }
  const source = serializeYaml({ schema_version: 1, ...policy, provenance });
  const preview = {
    destination: canonicalSkillSource,
    policy,
    conflicts,
    copies: copies.map((copy) => ({
      source: copy.item.path,
      destination: copy.destination,
      files: copy.item.files.map((file) => file.path),
      existing: copy.previous?.files.map((file) => file.path) ?? [],
    })),
    invalid: result.errors,
    skills: describe(result.packages),
    token: digest(
      JSON.stringify([
        project,
        legacy,
        request,
        state.source,
        result.detected,
        result.destinationNames,
        result.errors,
        result.packages.map((item) => [
          item.path,
          item.hash,
          item.files.map((file) => file.mode),
        ]),
      ]),
    ),
  };
  return { preview, copies, state, source };
}

export async function previewProjectSkills(
  project: string,
  input: unknown,
  legacy = false,
) {
  return (await prepare(project, input, legacy)).preview;
}

async function writePackage(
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

export async function applyProjectSkills(
  project: string,
  input: unknown,
  token: string,
  legacy = false,
) {
  const lock = await safePath(project, policyPath(project) + ".lock");
  await writeFile(lock, "", { flag: "wx" }).catch((error) => {
    if (error.code === "EEXIST") throw stale();
    throw error;
  });
  const completed: string[] = [];
  try {
    const plan = await prepare(project, input, legacy);
    if (token !== plan.preview.token) throw stale();
    if (plan.preview.conflicts.length)
      throw invalid("Resolve every listed skill conflict before applying.");
    if (plan.copies.length)
      await mkdir(
        await safePath(project, join(project, canonicalSkillSource)),
        { recursive: true },
      );
    for (const copy of plan.copies) {
      const target = await safePath(project, join(project, copy.destination));
      const siblings = (await readdir(dirname(target))).filter(
        (name) => key(name) === key(basename(target)),
      );
      if (copy.previous) {
        if (siblings.length !== 1 || siblings[0] !== basename(target))
          throw stale();
        const current = await readPackage(
          project,
          canonicalSkillSource,
          copy.destination,
          { files: 0, bytes: 0 },
        );
        if (current.hash !== copy.previous.hash) throw stale();
        const backupRoot = await safePath(
          project,
          join(project, privateSkillRoot, "skill-backups"),
        );
        await mkdir(backupRoot, { recursive: true, mode: 0o700 });
        const backup = await mkdtemp(join(backupRoot, "replaced-"));
        await rename(target, join(backup, basename(target)));
        completed.push(`Backed up ${copy.destination} to ${backup}`);
      } else if (siblings.length) throw stale();
      await writePackage(project, copy.destination, copy.item);
      completed.push(copy.destination);
    }
    if ((await settings(project)).source !== plan.state.source) throw stale();
    if (plan.state.source !== plan.source)
      await writeFileAtomic(plan.state.path, plan.source, 0o600);
    return { ...plan.preview, applied: completed };
  } catch (error) {
    if (completed.length || !(error instanceof ContextStoreError))
      throw invalid(
        `Skill apply interrupted. Completed: ${completed.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
      );
    throw error;
  } finally {
    await unlink(lock);
  }
}

export async function skillSourcePaths(project: string) {
  const custom = (await settings(project)).policy?.custom ?? [];
  return new Set(
    [...builtinSkillSources, ...legacySkillSources, ...custom].map(key),
  );
}

export async function exportSkillPackages(
  project: string,
  includePrivate = false,
  selectedPaths?: unknown,
) {
  const requested = list(selectedPaths);
  const state = requested && (await settings(project));
  const budget = { files: 0, bytes: 0 };
  const packages =
    requested && state
      ? await Promise.all(
          requested.map(async (path) => {
            const { source, name } = skillLocation(path, state);
            const pkg = await readPackage(project, source, path, budget);
            if (pkg.skill.name !== name)
              throw invalid(
                `Fix the package identity before exporting: ${path}`,
              );
            return pkg;
          }),
        )
      : await selectedPackages(project);
  return skillArchiveResources(packages, includePrivate);
}

export async function portableProjectSkillPackages(project: string, includePrivate = false) {
  const { policy } = await settings(project);
  const managed = await inventory(project, [], false, [canonicalSkillSource]);
  const selected = !policy && managed.detected.length
    ? selectInventoryPackages(managed) : await selectedPackages(project);
  const packages = new Map<string, Package>();
  const warnings = managed.errors.map(({ path, error }) => path + " — " + error);
  for (const source of managed.detected)
    if (source.error) warnings.push(source.path + " — " + source.error);
  for (const [name, group] of identicalGroups(managed.packages)) {
    if (group.every(({ hash }) => hash === group[0]!.hash)) packages.set(name, group[0]!);
    else warnings.push("Conflicting managed skill packages omitted: " + name);
  }
  const selectedNames = new Set<string>();
  for (const item of selected) {
    const local = packages.get(item.skill.name);
    if (local && local.hash !== item.hash) {
      warnings.push("Kept the managed skill package and excluded its conflicting external source: " + item.path);
      continue;
    }
    packages.set(item.skill.name, item);
    selectedNames.add(item.skill.name);
  }
  return { ...skillArchiveResources([...packages.values()], includePrivate), selectedNames, hasPolicy: Boolean(policy), warnings };
}

function skillArchiveResources(packages: Package[], includePrivate: boolean) {
  let skipped = 0;
  const omitted: { name: string; reason: "private" | "unsafe" }[] = [];
  const resources = packages.flatMap((item) => {
    if (item.skill.metadata.visibility === "private" && !includePrivate) {
      omitted.push({ name: item.skill.name, reason: "private" });
      return [];
    }
    try {
      checkResources(item);
    } catch {
      skipped++;
      omitted.push({ name: item.skill.name, reason: "unsafe" });
      return [];
    }
    const base = canonicalSkillSource + "/" + item.skill.name + "/";
    return [
      ...item.directories.map((directory) => ({
        path: base + directory + "/",
        bytes: Buffer.alloc(0),
        mode: 0o755,
        modified: 0,
        directory: true,
      })),
      ...item.files.map((file) => ({
        path: base + file.path,
        bytes: file.bytes,
        mode: file.mode,
        modified: file.modified ?? 0,
        directory: false,
      })),
    ];
  });
  return { resources, skipped, omitted };
}

export async function distributeProjectSkills(
  project: string,
  destination: string,
  includePrivate = false,
  reviewed?: string,
) {
  const target = await safePath(destination);
  if (!(await lstat(target)).isDirectory())
    throw invalid("Choose an existing destination project directory.");
  const { packages, detected, destinationNames } = await inventory(target, []);
  if (
    detected.some(
      (source) => source.path === canonicalSkillSource && source.error,
    )
  )
    throw invalid("The canonical skills destination is unavailable.");
  const copies: { item: Package; path: string }[] = [];
  const conflicts: string[] = [];
  const identical: string[] = [];
  for (const item of await selectedPackages(project)) {
    if (!includePrivate && item.skill.metadata.visibility === "private")
      continue;
    checkResources(item);
    const existing = packages.filter(
      (candidate) =>
        candidate.source === canonicalSkillSource &&
        candidate.skill.name === item.skill.name,
    );
    const path = canonicalSkillSource + "/" + item.skill.name;
    if (existing.length === 1 && existing[0]!.hash === item.hash)
      identical.push(existing[0]!.path);
    else if (
      existing.length ||
      destinationNames.some((name) => key(name) === key(item.skill.name))
    )
      conflicts.push(path);
    else copies.push({ item, path });
  }
  const token = digest(
    JSON.stringify([
      project,
      target,
      includePrivate,
      destinationNames,
      packages.map((item) => [item.path, item.hash]),
      conflicts,
      identical,
      copies.map(({ item, path }) => [
        item.path,
        path,
        item.hash,
        item.files.map((file) => file.mode),
      ]),
    ]),
  );
  const preview = {
    destination: join(target, canonicalSkillSource),
    token,
    conflicts,
    identical,
    copies: copies.map(({ item, path }) => ({
      source: item.path,
      destination: join(target, path),
      files: item.files.map((file) => file.path),
    })),
  };
  if (reviewed === undefined) return preview;
  if (reviewed !== token) throw stale();
  if (conflicts.length)
    throw invalid("Resolve destination skill conflicts before exporting.");
  const applied: string[] = [];
  if (copies.length) {
    const folder = await safePath(target, join(target, canonicalSkillSource));
    await mkdir(folder, { recursive: true });
    try {
      for (const { item, path } of copies) {
        if (
          (await readdir(folder)).some(
            (name) => key(name) === key(basename(path)),
          )
        )
          throw stale();
        await writePackage(target, path, item);
        applied.push(path);
      }
    } catch (error) {
      throw invalid(
        `Skill export interrupted. Copied: ${applied.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  return { ...preview, applied };
}
