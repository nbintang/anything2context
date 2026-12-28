import {
  globalApplicationFiles,
  isManagedMetadata,
  projectApplicationFiles,
  readApplicationFile,
} from "@/filesystem/application-file";
import { ContextStoreError } from "@/filesystem/errors";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import {
  convertYamlConfiguration,
  parseToml,
  renderDiff,
  configurationHasSecrets,
  scanSecrets,
} from "@anything2context/core";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

export async function migrateToml(
  root: string,
  scope: "global" | "project",
  approval?: string,
) {
  await safePath(root);
  const files = new Set(
    scope === "global" ? globalApplicationFiles : projectApplicationFiles,
  );
  if (scope === "global") {
    const directory = await safePath(
      root,
      join(root, "managed-skill-metadata"),
    );
    if (await exists(directory)) {
      for (const name of await readdir(directory)) {
        const path = "managed-skill-metadata/" + name;
        if (isManagedMetadata(path))
          files.add(path.replace(/\.yaml$/, ".toml"));
      }
    }
  }

  const alreadyToml: string[] = [];
  const conflicts: { file: string; error: string }[] = [];
  const changes: { file: string; from: string; diff: string }[] = [];
  const writes: {
    name: string;
    path: string;
    before: string;
    after: string;
  }[] = [];
  for (const name of [...files].sort()) {
    const file = await readApplicationFile(root, join(root, name));
    if (file.source === undefined) continue;
    if (file.format === "toml") {
      alreadyToml.push(file.path);
      continue;
    }
    try {
      if (scanSecrets(file.source).length)
        throw new Error("Possible secret in source.");
      let after: string;
      try {
        after = convertYamlConfiguration(file.source, name);
      } catch (error) {
        const message = (error as Error).message;
        throw new Error(
          /^(?:Value cannot be represented in TOML|Unsafe configuration key):/.test(
            message,
          )
            ? message
            : "Invalid YAML configuration.",
        );
      }
      if (configurationHasSecrets(after, "toml"))
        throw new Error("Possible secret in converted configuration.");
      const version = parseToml(after).schema_version;
      if (version !== 1 && !(name === "projects.toml" && version === 2))
        throw new Error("Unsupported schema_version.");
      changes.push({
        file: file.path,
        from: file.sourcePath!,
        diff: renderDiff(file.source, after),
      });
      writes.push({ name, path: file.path, before: file.source, after });
    } catch (error) {
      conflicts.push({
        file: file.sourcePath!,
        error: (error as Error).message,
      });
    }
  }

  const token = createHash("sha256")
    .update(JSON.stringify([root, scope, writes, alreadyToml]))
    .digest("hex");
  if (approval !== undefined) {
    if (approval !== token || conflicts.length)
      throw new ContextStoreError(
        412,
        "Configuration migration changed or has conflicts. Review a fresh preview.",
      );
    for (const write of writes) {
      await writeFileAtomic(
        write.path,
        write.after,
        0o600,
        async () => {
          const file = await readApplicationFile(root, join(root, write.name));
          if (file.format !== "yaml" || file.source !== write.before)
            throw new ContextStoreError(
              412,
              "Configuration changed: " + write.path,
            );
        },
        undefined,
        true,
      );
    }
  }
  return {
    changes,
    alreadyToml,
    conflicts,
    token,
    applied: approval !== undefined,
  };
}
