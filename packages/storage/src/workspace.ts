import {
  lstat,
  mkdir,
  readdir,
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
import { readProjectContextSource } from "./project-context-source.js";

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
export async function initialize(home: string, scope: "global" | "project", options: {inheritGlobal?: boolean; body?: string; defaultContext?: boolean} = {}) {
  await safePath(home);
  const created: string[] = [];
  for (const folder of [
    "skills",
    ...(scope === "global" ? ["templates", "cache"] : ["context"]),
  ])
    await mkdir(await safePath(home, join(home, folder)), { recursive: true });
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
  if (scope === "project" && options.defaultContext !== false && !(await legacyProjectContexts(home)).length)
    files["context/project.md"] = `---\nid: project-context\ntype: context\nscope: project\nvisibility: shared\nschema_version: 1\nupdated_at: ${new Date().toISOString().slice(0, 10)}\n---\n${options.body ?? "\n# Project Context\n\nDescribe project instructions here.\n"}`;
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
async function legacyProjectContexts(home: string): Promise<ContextLayer["entries"]> {
  if (!(await exists(home))) return [];
  const files = await readdir(await safePath(home), { withFileTypes: true });
  const entries: ContextLayer["entries"] = [];
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".md") || file.name.startsWith(".")) continue;
    const source = await safePath(home, join(home, file.name));
    const text = await readFile(source, "utf8");
    try {
      const document = parseContext(text);
      if (document.frontmatter.scope === "project") entries.push({ source, document, scope: "project" });
    } catch {
      // Root-level Markdown can be ordinary project documentation.
    }
  }
  return entries;
}

export async function projectContextSources(home: string) {
  return {
    canonical: await findMarkdownFiles(await safePath(home, join(home, "context"))),
    legacy: await legacyProjectContexts(home),
  };
}
export async function loadLayer(
  home: string,
  scope: ContextLayer["scope"],
): Promise<ContextLayer> {
  const config = parseConfiguration(await optional(join(home, "config.yaml")));
  const entries: ContextLayer["entries"] = [];
  if (scope === "global") return { scope, config, entries };
  const { canonical, legacy } = await projectContextSources(home);
  for (const source of canonical) {
    await safePath(home, source);
    const info = await lstat(source);
    const name = relative(home, source).split(sep).join("/");
    const { document } = readProjectContextSource(
      await readFile(source),
      name,
      info.mtime,
    );
    entries.push({ source, scope, document });
  }
  const canonicalIds = new Set(entries.map(({ document }) => document.frontmatter.id));
  entries.push(...legacy.filter(({ document }) => !canonicalIds.has(document.frontmatter.id)));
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
  const blocks = await expandBlocks(home, layers, profile);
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
  };
}
export async function migrate(home: string, apply = false) {
  const plan = [];
  const destinations = new Map<string, string>();
  for (const { source } of await legacyProjectContexts(home)) {
    const destination = join(
      home,
      "context",
      relative(home, source),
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
    throw new Error("Context conflict: inspect ctxt resolve");
}
