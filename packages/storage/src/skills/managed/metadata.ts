import {
  legacyYamlPath,
  readApplicationFile,
} from "@/filesystem/application-file";
import { writeFileAtomic } from "@/filesystem/file-operations";
import { exists, safePath } from "@/filesystem/paths";
import {
  managedDigest,
  managedError,
  managedRelative,
} from "@/skills/managed/paths";
import {
  parseConfigurationData,
  serializeApplicationData,
} from "@anything2context/core";
import { unlink } from "node:fs/promises";
import { join } from "node:path";

export interface ManagedOrganization {
  id?: string;
  category?: string;
  tags?: string[];
  added?: string;
  origin?: {
    type:
      "local" | "zip" | "folder" | "github" | "agent-source" | "custom-source";
    sourceId?: string;
    catalogVersion?: string;
    agentIds?: string[];
    source?: string;
    path?: string;
    ref?: string;
    commit?: string;
    digest?: string;
    packageLicense?: string | null;
    repositoryLicense?: string | null;
  };
}

async function organizationPath(home: string, name: string) {
  managedRelative(name);
  if (name.includes("/")) throw managedError("Invalid package directory.");
  return safePath(home, join(home, "managed-skill-metadata", name + ".toml"));
}

export async function managedOrganization(home: string, name: string) {
  const file = await readApplicationFile(
    home,
    await organizationPath(home, name),
  );
  const previous =
    file.source === undefined
      ? undefined
      : (parseConfigurationData(
          file.source,
          file.format,
        ) as ManagedOrganization & {
          schema_version: number;
          favorite?: unknown;
        });
  if (previous && previous.schema_version !== 1)
    throw managedError("Unsupported managed metadata version.");
  const { favorite: _favorite, ...metadata } = previous ?? {};
  return { ...metadata, id: previous?.id ?? managedDigest("managed:" + name) };
}

export async function putManagedOrganization(
  home: string,
  name: string,
  metadata: ManagedOrganization,
) {
  await writeFileAtomic(
    await organizationPath(home, name),
    serializeManagedOrganization(metadata),
    0o600,
  );
}

export function serializeManagedOrganization(metadata: ManagedOrganization) {
  return serializeApplicationData(
    { ...metadata, schema_version: 1 },
    "metadata.toml",
  );
}

export async function removeManagedOrganization(home: string, name: string) {
  const path = await organizationPath(home, name);
  for (const target of [legacyYamlPath(path), path]) {
    const file = await safePath(home, target);
    if (await exists(file)) await unlink(file);
  }
}
