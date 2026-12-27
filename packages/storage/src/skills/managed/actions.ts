import { maxArchiveBytes, maxArchiveFiles } from "@/filesystem/archive-paths";
import { ContextStoreError } from "@/filesystem/errors";
import { exists, safePath } from "@/filesystem/paths";
import { checkManagedReferences } from "@/skills/managed/editor";
import {
  type ManagedOrganization,
  managedOrganization,
  putManagedOrganization,
} from "@/skills/managed/metadata";
import {
  managedDigest,
  managedError,
  managedLock,
  managedName,
  managedPackagePath,
  managedRelative,
  managedRoot,
  managedStale,
} from "@/skills/managed/paths";
import { stageManagedPackage } from "@/skills/managed/publish";
import {
  renameManagedResources,
  validateManagedPackage,
} from "@/skills/managed/validation";
import {
  readPackageResources,
  resourceRevision,
} from "@/skills/package-resources";
import { parseYaml, serializeYaml } from "@anything2context/core";
import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

export async function createMySkill(
  home: string,
  name: string,
  description: string,
  organization: ManagedOrganization,
) {
  managedName(name);
  if (!description.trim() || description.length > 4096)
    throw managedError("Enter a description up to 4,096 characters.");
  const text =
    "---\n" +
    serializeYaml({ name, description: description.trim() }) +
    "---\n\n# " +
    name
      .split("-")
      .map((word) => word[0]!.toUpperCase() + word.slice(1))
      .join(" ") +
    "\n\n## Instructions\n\nAdd skill instructions here.\n";
  const resources = {
    directories: [],
    files: [{ path: "SKILL.md", bytes: Buffer.from(text), mode: 0o644 }],
  };
  const validation = validateManagedPackage(name, resources);
  if (validation.status === "invalid")
    throw managedError(
      validation.issues.map((issue) => issue.message).join("\n"),
    );
  return managedLock(home, async (root) => {
    await checkManagedReferences(home, name);
    await stageManagedPackage(home, root, name, resources);
    await putManagedOrganization(home, name, {
      ...organization,
      id: randomUUID(),
      added: new Date().toISOString(),
      origin: { type: "local" },
    });
    return { name };
  });
}

export async function organizeMySkill(
  home: string,
  name: string,
  organization: ManagedOrganization,
) {
  return managedLock(home, async (root) => {
    await managedPackagePath(root, name);
    await putManagedOrganization(home, name, {
      ...(await managedOrganization(home, name)),
      ...organization,
    });
    return { name };
  });
}

async function trashRoot(home: string) {
  return safePath(home, join(home, "managed-skill-trash"));
}

export async function listMySkillTrash(home: string) {
  const trash = await trashRoot(home);
  const entries = await readdir(trash, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/.test(entry.name)) continue;
    const batch = await safePath(trash, join(trash, entry.name));
    const names = (await readdir(batch, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    if (names.length === 1)
      items.push({
        id: entry.name,
        name: names[0]!,
        deleted: (await lstat(batch)).mtime.toISOString(),
      });
  }
  return items;
}

export async function restoreMySkill(
  home: string,
  id: string,
  approval?: string,
) {
  const prepare = async (root: string) => {
    const item = (await listMySkillTrash(home)).find(
      (entry) => entry.id === id,
    );
    if (!item) throw new ContextStoreError(404, "Trash item is missing.");
    const trash = await trashRoot(home);
    const path = id + "/" + item.name;
    const source = await safePath(trash, join(trash, path));
    const destination = await managedPackagePath(root, item.name, false);
    const revision = resourceRevision(
      await readPackageResources(trash, path, { files: 0, bytes: 0 }),
    );
    return {
      item,
      source,
      destination,
      token: managedDigest(JSON.stringify([id, item.name, revision])),
    };
  };
  if (!approval) return prepare(await managedRoot(home));
  return managedLock(home, async (root) => {
    const plan = await prepare(root);
    if (plan.token !== approval) throw managedStale();
    const batch = dirname(plan.source);
    const sidecar = await safePath(batch, join(batch, "metadata.yaml"));
    const metadata = await readFile(sidecar, "utf8").then(
      (source) => parseYaml(source) as ManagedOrganization,
      (error) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    await rename(plan.source, plan.destination);
    if (metadata) {
      await putManagedOrganization(home, plan.item.name, metadata);
      await unlink(sidecar);
    }
    await rmdir(batch);
    return { name: plan.item.name };
  });
}

type Action =
  | "rename"
  | "duplicate"
  | "trash"
  | "file"
  | "folder"
  | "move"
  | "remove"
  | "copy";

export async function changeMySkill(
  home: string,
  name: string,
  operation: Action,
  from?: string,
  to?: string,
  approval?: string,
) {
  async function prepare(root: string) {
    const folder = await managedPackagePath(root, name);
    const resources = await readPackageResources(root, name, {
      files: 0,
      bytes: 0,
    });
    const paths = [
      ...resources.directories,
      ...resources.files.map((file) => file.path),
    ];
    const revision = resourceRevision(resources);
    if (operation === "trash" || operation === "rename")
      await checkManagedReferences(home, name);
    if (operation === "rename" || operation === "duplicate") {
      await managedPackagePath(root, managedName(to ?? ""), false);
      await checkManagedReferences(home, to!);
      const copied = renameManagedResources(resources, to!);
      const validation = validateManagedPackage(to!, copied);
      if (validation.status === "invalid")
        throw managedError(
          validation.issues.map((issue) => issue.message).join("\n"),
        );
      if (operation === "rename") {
        const raw = copied.files.find((file) => file.path === "SKILL.md");
        const references =
          validateManagedPackage(to!, copied, false).skill?.body ?? "";
        const pattern = new RegExp("(^|[^a-z0-9-])" + name + "(/|\\\\)", "i");
        if (
          raw &&
          [
            references,
            ...copied.files
              .filter((file) => file !== raw)
              .map((file) => file.bytes.toString("utf8")),
          ].some((text) => pattern.test(text))
        )
          throw managedError(
            "Review references to the original package before renaming.",
          );
      }
    }
    if (
      operation === "move" ||
      operation === "remove" ||
      operation === "copy"
    ) {
      managedRelative(from ?? "");
      if (from === "SKILL.md" || !paths.includes(from!))
        throw managedError("Choose an existing resource other than SKILL.md.");
    }
    const copiedFile =
      operation === "copy"
        ? resources.files.find((file) => file.path === from)
        : undefined;
    if (operation === "copy" && !copiedFile)
      throw managedError("Choose an existing supporting file.");
    if (
      (operation === "file" || copiedFile) &&
      (resources.files.length >= maxArchiveFiles ||
        resources.files.reduce(
          (bytes, file) => bytes + file.bytes.length,
          copiedFile?.bytes.length ?? 0,
        ) > maxArchiveBytes)
    )
      throw managedError("Skill package resource limit exceeded.");
    if (
      operation === "file" ||
      operation === "copy" ||
      operation === "folder" ||
      operation === "move"
    ) {
      managedRelative(to ?? "");
      const parent = to!.includes("/")
        ? to!.slice(0, to!.lastIndexOf("/"))
        : "";
      if (
        (parent && !resources.directories.includes(parent)) ||
        to!.toLowerCase() === "skill.md" ||
        paths.some(
          (path) =>
            path.normalize("NFC").toLowerCase() ===
            to!.normalize("NFC").toLowerCase(),
        ) ||
        (from && to!.startsWith(from + "/")) ||
        (operation === "move" &&
          paths.some(
            (path) =>
              path.startsWith(from + "/") &&
              (to! + path.slice(from!.length)).split("/").length > 64,
          ))
      )
        throw managedError("Choose an unused path in an existing directory.");
    }
    const affected =
      operation === "move" || operation === "remove" || operation === "copy"
        ? paths.filter((path) => path === from || path.startsWith(from + "/"))
        : paths;
    return {
      token: managedDigest(
        JSON.stringify([name, operation, from, to, revision]),
      ),
      folder,
      resources,
      affected,
      copiedFile,
    };
  }
  if (!approval) {
    const plan = await prepare(await managedRoot(home));
    return { token: plan.token, affected: plan.affected, name };
  }
  return managedLock(home, async (root) => {
    const plan = await prepare(root);
    if (plan.token !== approval) throw managedStale();
    const metadata = await managedOrganization(home, name);
    if (operation === "trash") {
      const batch = await safePath(
        home,
        join(await trashRoot(home), randomUUID()),
      );
      await mkdir(batch, { recursive: true, mode: 0o700 });
      await writeFile(
        join(batch, "metadata.yaml"),
        serializeYaml({ ...metadata, schema_version: 1 }),
        { flag: "wx", mode: 0o600 },
      );
      await rename(plan.folder, join(batch, name));
      const oldMetadata = await safePath(
        home,
        join(home, "managed-skill-metadata", name + ".yaml"),
      );
      if (await exists(oldMetadata)) await unlink(oldMetadata);
    } else if (operation === "rename" || operation === "duplicate") {
      const next = to!;
      await stageManagedPackage(
        home,
        root,
        next,
        renameManagedResources(plan.resources, next),
      );
      await putManagedOrganization(
        home,
        next,
        operation === "rename"
          ? metadata
          : { ...metadata, id: randomUUID(), added: new Date().toISOString() },
      );
      if (operation === "rename") {
        const batch = await safePath(
          home,
          join(home, "managed-skill-recovery", randomUUID()),
        );
        await mkdir(batch, { recursive: true, mode: 0o700 });
        await rename(plan.folder, join(batch, name));
        const oldMetadata = await safePath(
          home,
          join(home, "managed-skill-metadata", name + ".yaml"),
        );
        if (await exists(oldMetadata)) await unlink(oldMetadata);
      }
    } else if (operation === "move") {
      await rename(
        await safePath(plan.folder, join(plan.folder, from!)),
        await safePath(plan.folder, join(plan.folder, to!)),
      );
    } else if (operation === "remove") {
      const source = await safePath(plan.folder, join(plan.folder, from!));
      const backup = await safePath(
        home,
        join(home, "managed-skill-recovery", randomUUID()),
      );
      await mkdir(backup, { recursive: true, mode: 0o700 });
      const original = join(backup, "original-path.txt");
      try {
        await writeFile(original, name + "/" + from + "\n", {
          flag: "wx",
          mode: 0o600,
        });
        await rename(source, join(backup, "resource"));
      } catch (error) {
        await unlink(original).catch(() => undefined);
        await rmdir(backup).catch(() => undefined);
        throw error;
      }
      return {
        name,
        backup: relative(home, join(backup, "resource")).split(sep).join("/"),
      };
    } else {
      const destination = await safePath(plan.folder, join(plan.folder, to!));
      if (operation === "folder") await mkdir(destination);
      else
        await writeFile(destination, plan.copiedFile?.bytes ?? "", {
          flag: "wx",
          mode: plan.copiedFile?.mode ?? 0o600,
        });
    }
    return {
      name: operation === "rename" || operation === "duplicate" ? to! : name,
    };
  });
}
