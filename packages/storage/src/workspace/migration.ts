import { layoutMarker } from "@/context/sources";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { restrictPrivateDirectory } from "@/filesystem/private-directory";
import { nestedSkillPaths } from "@/skills/project/discovery";
import {
  contextDirectory,
  legacyContextDirectory,
} from "@/workspace/context-home";
import { isUnsafeArchiveSegment } from "@anything2context/core";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  chmod,
  constants,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  utimes,
} from "node:fs/promises";
import { join } from "node:path";

function blocked(message: string): never {
  throw new ContextStoreError(422, message);
}

async function snapshot(root: string, skip: readonly string[] = []) {
  await safePath(root);
  if (!(await exists(root))) return undefined;
  const entries: {
    path: string;
    directory: boolean;
    hash: string;
    mtime: number;
    executable: number;
  }[] = [];

  async function visit(path: string) {
    const file = await safePath(root, join(root, path));
    const stat = await lstat(file);
    if (!stat.isDirectory() && (!path || !stat.isFile() || stat.nlink !== 1))
      blocked(
        "Storage migration requires regular files and directories without links.",
      );
    const hash = createHash("sha256");
    if (stat.isFile()) {
      for await (const chunk of createReadStream(file)) hash.update(chunk);
    }
    if (path)
      entries.push({
        path,
        directory: stat.isDirectory(),
        hash: hash.digest("hex"),
        mtime: stat.mtimeMs,
        executable: stat.isFile() ? stat.mode & 0o100 : 0,
      });
    if (!stat.isDirectory()) return;
    const names = (await readdir(file)).sort();
    const folded = new Set<string>();
    for (const name of names) {
      const key = name.normalize("NFC").toLowerCase();
      if (folded.has(key) || isUnsafeArchiveSegment(name))
        blocked("Storage contains a nonportable path or a case collision.");
      folded.add(key);
      if (
        /^(?:projects\.yaml|skill-sources\.yaml|managed-skills|write)\.lock(?:\.recover)?$/.test(
          name,
        )
      )
        blocked(
          "Storage is busy. Close the dashboard and other CLI processes, then retry.",
        );
      const child = path ? path + "/" + name : name;
      if (!skip.includes(child)) await visit(child);
    }
  }

  await visit("");
  return entries;
}

function comparable(
  entries: NonNullable<Awaited<ReturnType<typeof snapshot>>>,
) {
  return entries.map(({ path, directory, hash, executable }) => [
    path,
    directory,
    hash,
    executable,
  ]);
}

export async function migrateContextDirectory(
  parent: string,
  scope: "project" | "global",
  review?: string,
) {
  const source = join(parent, legacyContextDirectory);
  const destination = join(parent, contextDirectory);
  try {
    // Older project layouts used nested skill locations. Keep those originals
    // in the legacy tree and move active packages with the reviewed layout migrator.
    if (scope === "project") {
      for (const marker of [
        "projects.toml",
        "projects.yaml",
        "global",
        "registries.toml",
        "registries.yaml",
      ]) {
        if (await exists(await safePath(source, join(source, marker))))
          blocked("This is a shared home. Run a2c migrate --global.");
      }
    }
    const skip = scope === "project" ? nestedSkillPaths : [];
    if (
      skip.length &&
      !(await exists(await safePath(source, join(source, layoutMarker))))
    ) {
      for (const path of skip) {
        if (await exists(await safePath(source, join(source, path))))
          blocked(
            "Run a2c migrate --layout and apply its review to move legacy skills into .agents/skills first.",
          );
      }
    }

    const original = await snapshot(source, skip);
    const current = await snapshot(destination);
    const status = !original
      ? current
        ? "current-only"
        : "missing"
      : !current
        ? "ready"
        : JSON.stringify(comparable(original)) ===
            JSON.stringify(comparable(current))
          ? "already-copied"
          : "conflict";
    const token =
      status === "ready"
        ? createHash("sha256")
            .update(JSON.stringify([scope, source, destination, original]))
            .digest("hex")
        : undefined;
    const result = {
      scope,
      status,
      token,
      files: original?.filter((entry) => !entry.directory).length ?? 0,
    };

    if (!review) return result;
    if (status === "already-copied") return result;
    if (status === "conflict")
      blocked(
        "Both storage directories exist and differ. Preserve both and reconcile them before retrying.",
      );
    if (!(original && token && review === token))
      blocked("Storage changed since preview. Review migration again.");
    await safePath(parent);
    const temporary = await mkdtemp(join(parent, ".a2c-migration-"));
    try {
      await restrictPrivateDirectory(temporary);
      const staged = join(temporary, "data");
      await mkdir(staged, { mode: 0o700 });
      for (const entry of original) {
        const to = join(staged, entry.path);
        if (entry.directory) {
          await mkdir(to, { mode: 0o700 });
        } else {
          await copyFile(
            await safePath(source, join(source, entry.path)),
            to,
            constants.COPYFILE_EXCL,
          );
          if (process.platform !== "win32")
            await chmod(to, 0o600 | entry.executable);
          await utimes(to, new Date(entry.mtime), new Date(entry.mtime));
        }
      }
      const copied = (await snapshot(staged))!;
      if (
        JSON.stringify(comparable(copied)) !==
          JSON.stringify(comparable(original)) ||
        JSON.stringify(await snapshot(source, skip)) !==
          JSON.stringify(original) ||
        (await exists(await safePath(parent, destination)))
      )
        blocked("Storage changed during migration. Review migration again.");
      await restrictPrivateDirectory(staged);
      await rename(staged, destination);
      return { ...result, token: undefined, status: "copied" };
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  } catch (error) {
    if (error instanceof ContextStoreError) throw error;
    throw new ContextStoreError(
      422,
      "Storage migration could not read or safely copy the directories. Check accessibility, locks and symbolic links, then review again.",
    );
  }
}
