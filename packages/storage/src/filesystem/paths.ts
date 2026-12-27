import { lstat, realpath } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
  sep,
} from "node:path";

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

/** Resolve Windows aliases after checking each component for links. */
export async function canonicalLocalPath(path: string): Promise<string> {
  const selected = await safePath(path);
  if (process.platform !== "win32") return selected;

  const tail: string[] = [];
  let parent = selected;
  while (!(await exists(parent))) {
    const next = dirname(parent);
    if (next === parent) return selected;
    tail.unshift(basename(parent));
    parent = next;
  }
  return join(await realpath(parent), ...tail);
}
