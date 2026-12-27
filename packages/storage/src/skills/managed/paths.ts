import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { safePath } from "@/filesystem/paths";
import { globalSkillDirectory } from "@/skills/configured-source";
import { skillNamePattern } from "@anything2context/core";
import { createHash } from "node:crypto";
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

export const managedDigest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

export const managedError = (message: string) =>
  new ContextStoreError(422, message);

export const managedStale = () =>
  new ContextStoreError(412, "Package changed. Review the latest version.");

export const fold = (name: string) => name.normalize("NFC").toLowerCase();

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

export function physicalPackageKey(path: string) {
  return process.platform === "win32" ? path.toLowerCase() : path;
}
