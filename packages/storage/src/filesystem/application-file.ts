import { exists, safePath } from "@/filesystem/paths";
import { readFile } from "node:fs/promises";

export function legacyYamlPath(path: string) {
  return path.replace(/\.toml$/, ".yaml");
}

export async function applicationFile(root: string, destination: string) {
  const path = await safePath(root, destination);
  if (await exists(path))
    return { path, sourcePath: path, format: "toml" as const };
  const legacy = await safePath(root, legacyYamlPath(path));
  if (await exists(legacy))
    return { path, sourcePath: legacy, format: "yaml" as const };
  return { path, sourcePath: undefined, format: "toml" as const };
}

export async function readApplicationFile(root: string, path: string) {
  const file = await applicationFile(root, path);
  const source =
    file.sourcePath === undefined
      ? undefined
      : await readFile(file.sourcePath, "utf8");
  return { ...file, source };
}

export const globalPortableApplicationFiles = [
  "config.toml",
  "ai/providers.toml",
  "layout.toml",
  "registries.toml",
];
export const globalApplicationFiles = [
  ...globalPortableApplicationFiles,
  "projects.toml",
  "agent-sources.toml",
];

export const projectApplicationFiles = [
  "config.toml",
  "ai.toml",
  "layout.toml",
  "profile.local.toml",
  "skill-sources.toml",
];

export function isManagedMetadata(path: string) {
  return /^managed-skill-metadata\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:yaml|toml)$/.test(
    path,
  );
}
