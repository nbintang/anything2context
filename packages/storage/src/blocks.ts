import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  parseContext,
  scanSecrets,
  matchesProfile,
  type ContextProfile,
  type ContextLayer,
  type ContextDocument,
} from "@contextant/core";
import { exists, safePath } from "./workspace.js";

const reference =
  /^([a-z0-9][a-z0-9-]*)@((?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8}))$/;
const visibility = { private: 0, shared: 1, public: 2 };

export async function listReusableBlocks(home: string) {
  const root = await safePath(home, join(home, "blocks"));
  if (!(await exists(root))) return [];
  const pins: string[] = [];
  for (const folder of await readdir(root, { withFileTypes: true })) {
    if (!folder.isDirectory() || !reference.test(`${folder.name}@1.0.0`))
      continue;
    for (const file of await readdir(
      await safePath(root, join(root, folder.name)),
      { withFileTypes: true },
    )) {
      if (!file.isFile() || !file.name.endsWith(".md")) continue;
      const pin = `${folder.name}@${file.name.slice(0, -3)}`;
      if (reference.test(pin)) pins.push(pin);
    }
  }
  return pins.sort();
}

function newer(a: string, b: string) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  return left[0]! - right[0]! || left[1]! - right[1]! || left[2]! - right[2]!;
}

/** Blocks live in the global library. Project sources pin each included version. */
export async function expandBlocks(
  home: string,
  layers: ContextLayer[],
  inherit: boolean,
  profile: ContextProfile,
) {
  const sources = new Map<
    string,
    { document: ContextDocument; path: string; latest: string }
  >();
  async function load(pin: string) {
    const cached = sources.get(pin);
    if (cached) return cached;
    const parsed = reference.exec(pin);
    if (!parsed || !inherit)
      throw new Error("Invalid or unavailable global block: " + pin);
    const [, id, version] = parsed;
    const folder = await safePath(home, join(home, "blocks", id!));
    const path = await safePath(folder, join(folder, version + ".md"));
    if (!(await exists(path))) throw new Error("Missing block: " + pin);
    const text = await readFile(path, "utf8");
    if (scanSecrets(text).length) throw new Error("Secret in block: " + pin);
    const document = parseContext(text);
    const meta = document.frontmatter;
    if (
      meta.scope !== "global" ||
      meta.id !== id ||
      meta.version !== version ||
      typeof meta.name !== "string" ||
      !meta.name.trim() ||
      !Array.isArray(meta.tags)
    )
      throw new Error("Invalid block metadata: " + pin);
    const versions = (await readdir(folder, { withFileTypes: true }))
      .filter((file) => file.isFile() && file.name.endsWith(".md"))
      .map((file) => file.name.slice(0, -3))
      .filter((v) => reference.test(id + "@" + v));
    const latest = versions.sort(newer).at(-1) ?? version!;
    const block = { document, path, latest };
    sources.set(pin, block);
    return block;
  }
  const dependencies: {
    source: string;
    pin: string;
    path: string;
    latest: string;
  }[] = [];
  for (const layer of layers) {
    for (const entry of layer.entries) {
      if (!matchesProfile(entry.document.frontmatter.profiles, profile))
        continue;
      const includes = entry.document.frontmatter.includes;
      if (includes === undefined) continue;
      if (
        !Array.isArray(includes) ||
        includes.some((pin) => typeof pin !== "string")
      )
        throw new Error("includes must be an array of exact block references");
      const bodies = [entry.document.body];
      for (const pin of new Set<string>(includes)) {
        const block = await load(pin);
        if (block.document.frontmatter.includes !== undefined)
          throw new Error("Nested block includes are unsupported: " + pin);
        if (
          visibility[block.document.frontmatter.visibility] <
          visibility[entry.document.frontmatter.visibility]
        )
          throw new Error("Block is more private than its destination: " + pin);
        bodies.push(block.document.body);
        dependencies.push({
          source: entry.source,
          pin,
          path: block.path,
          latest: block.latest,
        });
      }
      entry.document = { ...entry.document, body: bodies.join("\n\n") };
    }
  }
  return dependencies;
}
