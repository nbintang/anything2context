import { exists, safePath } from "@/filesystem/paths";
import {
  managedPackagePath,
  managedRelative,
  managedStale,
} from "@/skills/managed/paths";
import { type SkillResources } from "@/skills/managed/validation";
import {
  readPackageResources,
  resourceRevision,
} from "@/skills/package-resources";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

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
