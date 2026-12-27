import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  utimes,
  writeFile,
  rename,
  mkdtemp,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  contextFolder,
  parseConfiguration,
  parseProfile,
  parseYaml,
  object,
  parseSkill,
  resolveContext,
  resolveSkills,
  serializeYaml,
  scanSecrets,
  type ContextLayer,
} from "@anything2context/core";
import { ContextStoreError } from "./files.js";
import { expandBlocks } from "./blocks.js";
import { projectContextHome, resolveContextHome } from "./context-home.js";
import {
  canonicalLocalPath,
  exists,
  findMarkdownFiles,
  safePath,
  writeFileAtomic,
  rememberArchivePath,
} from "./files.js";
export { exists, safePath } from "./files.js";
import {
  layoutMarker,
  legacyContext,
  projectContextSources,
  readProjectContextSource,
} from "./project-context-source.js";
import {
  applyProjectSkills,
  legacySkillSources,
  previewProjectSkills,
  projectSkills,
} from "./project-skills.js";

async function optional(path: string) {
  return (await exists(path))
    ? readFile(await safePath(dirname(path), path), "utf8")
    : undefined;
}
export async function discoverProject(
  start = process.cwd(),
  home = resolveContextHome(),
): Promise<string | undefined> {
  let current = resolve(start);
  while (true) {
    const candidate = projectContextHome(current);
    const globalDirectory =
      (await exists(join(candidate, "projects.yaml"))) ||
      (await exists(join(candidate, "global"))) ||
      (await exists(join(candidate, "registries.yaml")));
    if (!globalDirectory && (await exists(candidate))) {
      await safePath(candidate);
      if (!(await lstat(candidate)).isDirectory())
        throw new Error("Project .a2c must be a directory");
      const root = await canonicalLocalPath(current);
      const shared = await canonicalLocalPath(home);
      if (relative(shared, join(root, basename(candidate))) !== "") return root;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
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
    "config.yaml": serializeYaml({
      schema_version: 1,
      inherit_global: options.inheritGlobal ?? true,
      settings: {},
      skills: {},
    }),
    ".gitignore":
      "cache/\nprivate/\ncredentials*\n*.local.yaml\n*.bak\n*.lock\n",
  };
  const sources = await projectContextSources(home);
  if (
    scope === "project" &&
    options.defaultContext !== false &&
    !sources.canonical.length &&
    !sources.legacy.length
  )
    files["project.md"] =
      `---\nid: project-context\ntype: context\nscope: project\nvisibility: shared\nschema_version: 1\nupdated_at: ${new Date().toISOString().slice(0, 10)}\n---\n${options.body ?? "\n# Project Context\n\nDescribe project instructions here.\n"}`;
  if (scope === "global") {
    files["registries.yaml"] = serializeYaml({
      schema_version: 1,
      registries: [],
    });
    files["projects.yaml"] = serializeYaml({ schema_version: 2, projects: [] });
  }
  for (const [name, source] of Object.entries(files)) {
    const path = await safePath(home, join(home, name));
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
export async function loadLayer(
  home: string,
  scope: ContextLayer["scope"],
): Promise<ContextLayer> {
  const config = parseConfiguration(await optional(join(home, "config.yaml")));
  const entries: ContextLayer["entries"] = [];
  const { canonical, legacy } = await projectContextSources(home);
  const slots = new Map<string, Buffer>();
  for (const source of [...canonical, ...legacy]) {
    const name = relative(home, source).split(sep).join("/");

    await safePath(home, source);
    const { mtime } = await lstat(source);
    const bytes = await readFile(source);
    if (
      name.startsWith("context/") &&
      slots.get(name.slice("context/".length))?.equals(bytes)
    )
      continue;
    const { document } = readProjectContextSource(bytes, name, mtime, scope);
    entries.push({ source, scope, document });
    slots.set(name, bytes);
  }
  return { scope, config, entries };
}
export async function setProjectProfile(
  dir: string | undefined,
  home: string,
  value: string,
) {
  const profile = parseProfile(value);
  const root = await discoverProject(dir, home);
  if (!root) throw new Error("No initialized project found");
  const path = await safePath(
    root,
    join(projectContextHome(root), "profile.local.yaml"),
  );
  await writeFileAtomic(
    path,
    serializeYaml({ schema_version: 1, profile }),
    0o600,
  );
}
export async function globalSkillDirectory(home: string) {
  const config = parseConfiguration(await optional(join(home, "config.yaml")));
  const source = config.settings.skill_source;
  if (source !== undefined) {
    if (
      typeof source !== "string" ||
      !isAbsolute(source) ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(source))
    )
      throw new ContextStoreError(
        422,
        "Global skill_source must be an absolute local path.",
      );
    const folder = await safePath(source);
    if (
      folder === resolve(home) ||
      (relative(home, folder).split(sep)[0] !== ".." &&
        !isAbsolute(relative(home, folder)))
    )
      throw new ContextStoreError(
        422,
        "Choose a global skill source outside the Anything2Context home.",
      );
    return folder;
  }
  const legacy = await safePath(home, join(home, "skills"));
  return (await exists(legacy)) ? legacy : undefined;
}

export function globalSkillManifests(folder: string) {
  return findMarkdownFiles(folder, /^SKILL\.md$/);
}

async function loadWorkspaceSkills(
  home: string,
  project: string | undefined,
  activation: ContextLayer["config"]["skills"],
) {
  const skillSources = project ? await projectSkills(project) : [];
  if (!project) {
    const folder = await globalSkillDirectory(home);
    for (const path of folder ? await globalSkillManifests(folder) : [])
      skillSources.push(
        parseSkill(
          await readFile(await safePath(folder!, path), "utf8"),
          path,
          "global",
        ),
      );
  }
  return resolveSkills(
    skillSources,
    Object.fromEntries(
      Object.entries(activation).filter(([name]) =>
        skillSources.some((skill) => skill.name === name),
      ),
    ),
  );
}

export async function loadWorkspaceSummary(home: string, project?: string) {
  const scope = project ? "project" : "global";
  const layer = await loadLayer(
    project ? projectContextHome(project) : home,
    scope,
  );
  const skills = await loadWorkspaceSkills(home, project, layer.config.skills);
  return {
    documents: layer.entries.length,
    skills: skills
      .filter((skill) => skill.scope === scope)
      .map((skill) => skill.name),
  };
}

export async function loadWorkspace(
  options: {
    home?: string;
    dir?: string;
    global?: boolean;
    projectOnly?: boolean;
    profile?: string;
  } = {},
) {
  const home = resolveContextHome(options.home);
  const project = options.global
    ? undefined
    : await discoverProject(options.dir, home);
  if (options.projectOnly && !project)
    throw new Error("No initialized project found");
  const local = project
    ? await loadLayer(projectContextHome(project), "project")
    : undefined;
  const inherit =
    !options.projectOnly && local?.config.inherit_global !== false;
  const global = inherit
    ? await loadLayer(home, "global")
    : { scope: "global" as const, config: parseConfiguration(), entries: [] };
  const layers = [
    ...(!options.projectOnly && local?.config.inherit_global !== false
      ? [global]
      : []),
    ...(local ? [local] : []),
  ];
  const saved =
    project && options.profile === undefined
      ? await optional(
          await safePath(
            project,
            join(projectContextHome(project), "profile.local.yaml"),
          ),
        )
      : undefined;
  const state = saved === undefined ? undefined : object(parseYaml(saved));
  if (state && state.schema_version !== 1)
    throw new Error("Unsupported profile schema_version");
  const profile = parseProfile(
    options.profile ?? state?.profile ?? "development",
  );
  const blocks = await expandBlocks(home, layers, profile);
  const resolution = resolveContext(layers, profile);
  const skills = await loadWorkspaceSkills(
    home,
    project,
    (project ? local : global)?.config.skills ?? {},
  );
  return {
    home,
    project,
    layers,
    resolution,
    blocks,
    profile,
    skills,
  };
}
export async function migrate(
  home: string,
  apply = false,
  reviewed?: string,
  scope: "project" | "global" = "project",
  skillDecisions?: unknown,
) {
  const marker = await safePath(home, join(home, layoutMarker));
  const { canonical, legacy } = await projectContextSources(home);
  const operations = [];
  const conflicts: string[] = [];
  const paths = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const source of canonical) {
    const name = relative(home, source).split(sep).join("/");
    const { mtime } = await lstat(await safePath(home, source));
    const { document } = readProjectContextSource(
      await readFile(source),
      name,
      mtime,
      scope,
    );
    ids.set(document.frontmatter.id, source);
  }
  for (const source of legacy) {
    const name = relative(join(home, legacyContext), source);
    const destination = await safePath(home, join(home, name));
    if (
      name
        .split(sep)
        .slice(0, -1)
        .some(
          (part) =>
            !contextFolder(part) || part.toLowerCase() === legacyContext,
        )
    ) {
      conflicts.push(destination);
      continue;
    }
    const bytes = await readFile(await safePath(home, source));
    const { mtime } = await lstat(source);
    const { document } = readProjectContextSource(
      bytes,
      "context/" + name.split(sep).join("/"),
      mtime,
      scope,
    );
    const prior = ids.get(document.frontmatter.id);
    if (prior && prior !== destination)
      conflicts.push("Duplicate context ID: " + document.frontmatter.id);
    ids.set(document.frontmatter.id, destination);
    try {
      rememberArchivePath(paths, name.split(sep));
    } catch {
      conflicts.push(destination);
    }
    if (scanSecrets(bytes.toString("utf8")).length) {
      conflicts.push("Possible secret: " + source);
      continue;
    }
    let parent = home;
    let collision = false;
    for (const segment of name.split(sep)) {
      const names = await readdir(parent).catch((error) => {
        if (error.code === "ENOENT") return [];
        if (error.code === "ENOTDIR") {
          collision = true;
          return [];
        }
        throw error;
      });
      if (
        names.some(
          (entry) =>
            entry !== segment &&
            entry.normalize("NFC").toLowerCase() ===
              segment.normalize("NFC").toLowerCase(),
        )
      )
        collision = true;
      parent = join(parent, segment);
    }
    const present = !collision && (await exists(destination));
    if (
      collision ||
      (present &&
        (!(await lstat(destination)).isFile() ||
          !bytes.equals(await readFile(destination))))
    )
      conflicts.push(destination);
    operations.push({ source, destination, bytes, mtime, present, collision });
  }
  const project = dirname(home);
  const sources: string[] = [];
  if (scope === "project" && !(await exists(marker))) {
    for (const path of legacySkillSources.filter((path) => path.startsWith(basename(home) + "/"))) {
      const folder = await safePath(project, join(project, path));
      if (await exists(folder)) sources.push(path);
    }
  }
  const decisions = skillDecisions === undefined ? {} : object(skillDecisions);
  const input = {
    mode: "merge",
    sources,
    consolidate: true,
    choices: decisions.choices,
    renames: decisions.renames,
  };
  const skills = sources.length
    ? await previewProjectSkills(project, input, true)
    : undefined;
  const token = createHash("sha256")
    .update(
      JSON.stringify([
        home,
        operations.map(
          ({ source, destination, bytes, mtime, present, collision }) => [
            source,
            destination,
            createHash("sha256").update(bytes).digest("hex"),
            mtime,
            present,
            collision,
          ],
        ),
        conflicts,
        skills?.token,
      ]),
    )
    .digest("hex");
  const files = operations
    .filter((item) => !item.present)
    .map(({ source, destination }) => ({ source, destination }));
  const preview = { files, conflicts, skills, token };
  if (!apply) return preview;
  if (reviewed !== token)
    throw new ContextStoreError(
      412,
      "Migration changed. Review a fresh preview.",
    );
  if (
    conflicts.length ||
    skills?.conflicts.length ||
    skills?.invalid.some((item) => sources.includes(item.source))
  )
    throw new ContextStoreError(
      422,
      "Resolve migration conflicts or invalid packages before applying.",
    );
  const applied: string[] = [];
  try {
    for (const { source, destination, bytes, mtime, present } of operations) {
      if (present) continue;
      await safePath(home, destination);
      if (!bytes.equals(await readFile(await safePath(home, source))))
        throw new Error("Context source changed: " + source);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes, { flag: "wx", mode: 0o600 });
      applied.push(destination);
      await utimes(destination, mtime, mtime);
    }
    if (skills) await applyProjectSkills(project, input, skills.token, true);
    if (!(await exists(marker)))
      await writeFile(marker, serializeYaml({ schema_version: 1, layout: 2 }), {
        flag: "wx",
      });
  } catch (error) {
    throw new ContextStoreError(
      422,
      `Migration interrupted. Copied: ${applied.join(", ") || "none"}. ${error instanceof Error ? error.message : error}`,
    );
  }
  return { ...preview, applied };
}
export async function cleanLegacyLayout(
  home: string,
  token?: string,
  scope: "project" | "global" = "project",
) {
  if (!(await exists(await safePath(home, join(home, layoutMarker)))))
    throw new ContextStoreError(
      422,
      "Apply the layout migration before cleanup.",
    );
  const candidates =
    scope === "global"
      ? [legacyContext]
      : [
          legacyContext,
          ...new Set(legacySkillSources
            .map((path) => path.slice(path.indexOf("/") + 1))
            .filter((path) => !path.startsWith("context/"))),
        ];
  const sources = [];
  for (const name of candidates) {
    const path = await safePath(home, join(home, name));
    if (await exists(path)) {
      const stat = await lstat(path, { bigint: true });
      if (stat.isDirectory())
        sources.push({
          name,
          path,
          version: String(stat.ino) + ":" + String(stat.mtimeNs),
        });
    }
  }
  const trash = await safePath(home, join(home, "private/trash"));
  const revision = createHash("sha256")
    .update(JSON.stringify([home, sources]))
    .digest("hex");
  const preview = {
    token: revision,
    sources: sources.map(({ path }) => path),
    destination: trash,
  };
  if (token === undefined || !sources.length) return preview;
  if (token !== revision)
    throw new ContextStoreError(
      412,
      "Legacy paths changed. Review cleanup again.",
    );
  await mkdir(trash, { recursive: true, mode: 0o700 });
  const moved = [];
  try {
    for (const { name, path } of sources) {
      const batch = await mkdtemp(join(trash, "legacy-"));
      const target = join(batch, name.split("/").at(-1)!);
      await rename(await safePath(home, path), await safePath(home, target));
      moved.push({ source: path, destination: target });
    }
  } catch (error) {
    throw new ContextStoreError(
      422,
      `Cleanup interrupted. Moved: ${moved.map((item) => item.destination).join(", ")}. ${error instanceof Error ? error.message : error}`,
    );
  }
  return { ...preview, moved };
}
export function validateWorkspace(
  workspace: Awaited<ReturnType<typeof loadWorkspace>>,
) {
  for (const layer of workspace.layers)
    for (const entry of layer.entries) {
      if (
        scanSecrets(
          serializeYaml(entry.document.frontmatter) + entry.document.body,
        ).length
      )
        throw new Error(`Secret terdeteksi: ${entry.source}`);
    }
  if (
    workspace.resolution.diagnostics.some(
      (d) => d.kind === "conflict" || d.message === "Repeated instruction",
    )
  )
    throw new Error("Context conflict: inspect a2c resolve");
}
