import { writeFileAtomic } from "@/filesystem/file-operations";
import { safePath } from "@/filesystem/paths";
import {
  managedDigest,
  managedError,
  managedRelative,
} from "@/skills/managed/paths";
import { parseYaml, serializeYaml } from "@anything2context/core";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface ManagedOrganization {
  id?: string;
  category?: string;
  tags?: string[];
  favorite?: boolean;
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
  return safePath(home, join(home, "managed-skill-metadata", name + ".yaml"));
}

export async function managedOrganization(home: string, name: string) {
  const path = await organizationPath(home, name);
  const source = await readFile(path, "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  const previous = source
    ? (parseYaml(source) as ManagedOrganization & { schema_version: number })
    : undefined;
  if (previous && previous.schema_version !== 1)
    throw managedError("Unsupported managed metadata version.");
  return { ...previous, id: previous?.id ?? managedDigest("managed:" + name) };
}

export async function putManagedOrganization(
  home: string,
  name: string,
  metadata: ManagedOrganization,
) {
  await writeFileAtomic(
    await organizationPath(home, name),
    serializeYaml({ ...metadata, schema_version: 1 }),
    0o600,
  );
}
