import {
  lstat,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  constants,
} from "node:fs/promises";
import {
  dirname,
  join,
  parse,
  relative,
  resolve,
  sep,
  isAbsolute,
} from "node:path";
import {
  parseConfiguration,
  parseProfile,
  parseYaml,
  object,
  parseContext,
  parseSkill,
  resolveContext,
  resolveSkills,
  serializeYaml,


  scanSecrets,
  type ContextLayer,
} from "@contextant/core";
import { expandBlocks } from "./blocks.js";
import { resolveContextHome } from "./context-home.js";
import { findMarkdownFiles, writeFileAtomic } from "./files.js";

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && e.code === "ENOENT")
      return false;
    throw e;
  }
}
/** Reject links in every existing component before any file access. */
export async function safePath(root: string, target = root): Promise<string> {
  const base = resolve(root),
    path = resolve(target),
    rel = relative(base, path);
  if (
    isAbsolute(rel) ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    resolve(base, rel) !== path
  )
    throw new Error("Path outside authorized directory");
  let current = parse(path).root;
  for (const part of path.slice(current.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    if ((await exists(current)) && (await lstat(current)).isSymbolicLink())
      throw new Error(`Symbolic links are not allowed: ${current}`);
  }
  return path;
}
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
    const candidate = join(current, ".contextant");
    const globalDirectory =
      (await exists(join(candidate, "projects.yaml"))) ||
      (await exists(join(candidate, "global"))) ||
      (await exists(join(candidate, "registries.yaml")));
    if (
      candidate !== resolve(home) &&
      !globalDirectory &&
      (await exists(candidate))
    ) {
      await safePath(candidate);
      if (!(await lstat(candidate)).isDirectory())
        throw new Error("Project .contextant must be a directory");
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}
export async function initialize(home: string, scope: "global" | "project", options: {inheritGlobal?: boolean; targets?: string[]; body?: string} = {}) {
  await safePath(home);
  const created: string[] = [];
  for (const folder of [
    "context",
    "skills",
    ...(scope === "global" ? ["templates", "cache"] : ["rules"]),
  ])
    await mkdir(await safePath(home, join(home, folder)), { recursive: true });
  const files: Record<string, string> = {
    "config.yaml": serializeYaml({
      schema_version: 1,
      inherit_global: options.inheritGlobal ?? true,
      targets: options.targets ?? ["agents-md", "claude-md", "cursor"],
      settings: {},
      skills: {},
    }),
    ["context/" + (scope === "global" ? "preferences.md" : "project.md")]:
      `---\nid: ${scope}-context\ntype: context\nscope: ${scope}\nvisibility: ${scope === "global" ? "private" : "shared"}\nschema_version: 1\nupdated_at: ${new Date().toISOString().slice(0, 10)}\n---\n\n# ${scope === "global" ? "Global" : "Project"} Context\n\nDescribe ${scope === "global" ? "personal preferences" : "project instructions"} here.\n`,
    ".gitignore":
      "cache/\nprivate/\ncredentials*\n*.local.yaml\n*.bak\n*.lock\n",
  };
  if (scope === "project" && options.body !== undefined) files["context/project.md"] = files["context/project.md"]!.split("\n---\n")[0] + "\n---\n" + options.body;
  if (scope === "global") {
    files["registries.yaml"] = serializeYaml({
      schema_version: 1,
      registries: [],
    });
    files["projects.yaml"] = serializeYaml({ schema_version: 2, projects: [] });
  }
  // Legacy sources remain authoritative until explicit migration.
  if ((await legacyFiles(home)).length)
    delete files[
      "context/" + (scope === "global" ? "preferences.md" : "project.md")
    ];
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
async function legacyFiles(home: string) {
  if (!(await exists(home))) return [];
  await safePath(home);
  const files = (await findMarkdownFiles(home)).filter(
    (path) =>
      dirname(path) === resolve(home) ||
      path.startsWith(join(resolve(home), "global") + sep),
  );
  return files;
}
export async function loadLayer(
  home: string,
  scope: ContextLayer["scope"],
): Promise<ContextLayer> {
  const config = parseConfiguration(await optional(join(home, "config.yaml")));
  const modern = await safePath(home, join(home, "context"));
  const files = (await exists(modern)) ? await findMarkdownFiles(modern) : [];
  const selected = files.length ? files : await legacyFiles(home);
  if (scope === "project") selected.push(...await findMarkdownFiles(await safePath(home, join(home, "rules"))));
  const entries: ContextLayer["entries"] = [];
  for (const source of selected) {
    await safePath(home, source);
    const document = parseContext(await readFile(source, "utf8"));
    entries.push({ source, scope, document });
  }
  return { scope, config, entries };
}
export async function setProjectProfile(dir: string | undefined, home: string, value: string) {
  const profile = parseProfile(value);
  const root = await discoverProject(dir, home);
  if (!root) throw new Error("No initialized project found");
  const path = await safePath(root, join(root, ".contextant", "profile.local.yaml"));
  await writeFileAtomic(path, serializeYaml({schema_version: 1, profile}), 0o600);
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
    ? await loadLayer(join(project, ".contextant"), "project")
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
  const saved = project && options.profile === undefined
    ? await optional(await safePath(project, join(project, ".contextant", "profile.local.yaml"))) : undefined;
  const state = saved === undefined ? undefined : object(parseYaml(saved));
  if (state && state.schema_version !== 1) throw new Error("Unsupported profile schema_version");
  const profile = parseProfile(options.profile ?? state?.profile ?? "development");
  const blocks = await expandBlocks(home, layers, inherit, profile);
  const resolution = resolveContext(layers, profile);
  const skillSources = [];
  for (const [root, scope] of [
    [home, "global"],
    ...(project ? [[join(project, ".contextant"), "project"]] : []),
  ] as [string, "global" | "project"][]) {
    const folder = await safePath(root, join(root, "skills"));
    for (const path of await findMarkdownFiles(folder))
      if (path.endsWith(`${sep}SKILL.md`))
        skillSources.push(
          parseSkill(
            await readFile(await safePath(root, path), "utf8"),
            path,
            scope,
          ),
        );
  }
  const activation = Object.assign(
    Object.create(null),
    ...layers.map((layer) => layer.config.skills),
  );
  const skills = resolveSkills(skillSources, activation);
  return {
    home,
    project,
    layers,
    resolution,
    blocks,
    profile,
    skills,
    targets: local?.config.targets.length
      ? local.config.targets
      : global.config.targets,
  };
}
export async function migrate(home: string, apply = false) {
  const plan = [];
  const destinations = new Map<string, string>();
  for (const source of await legacyFiles(home)) {
    const destination = join(
      home,
      "context",
      relative(home, source).replace(/^global[\\/]/, ""),
    );
    await safePath(home, destination);
    const content = await readFile(await safePath(home, source), "utf8");
    parseContext(content);
    const key =
      process.platform === "win32" ? destination.toLowerCase() : destination;
    const planned = destinations.get(key);
    if (planned !== undefined) {
      if (planned !== content)
        throw new Error(`Migration conflict: ${destination}`);
      continue;
    }
    destinations.set(key, content);
    if (await exists(destination)) {
      if ((await readFile(destination, "utf8")) !== content)
        throw new Error(`Migration conflict: ${destination}`);
      continue;
    }
    plan.push({ source, destination });
  }
  if (apply)
    for (const item of plan) {
      await safePath(home, item.destination);
      await mkdir(dirname(item.destination), { recursive: true });
      await copyFile(item.source, item.destination, constants.COPYFILE_EXCL);
    }
  return plan;
}
export function validateExport(
  workspace: Awaited<ReturnType<typeof loadWorkspace>>,
  includePrivate = false,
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
    throw new Error("Context conflict: inspect ctxt resolve");
  const entries = workspace.resolution.entries.filter(
    (e) => includePrivate || e.document.frontmatter.visibility !== "private",
  );
  const allowed = new Set(entries.map((e) => e.source));
  return {
    ...workspace.resolution,
    entries,
    documents: workspace.resolution.documents.filter((_, index) =>
      allowed.has(workspace.resolution.entries[index]!.source),
    ),
  };
}

