import {
  catalogSchema,
  type CatalogSkill,
  type RegistryManifest,
} from "@/skills/registry/registry-schema";

export function catalogStatistics(skills: readonly CatalogSkill[]) {
  return {
    skills: skills.length,
    repositories: new Set(skills.map(({ source }) => source.repositoryId)).size,
    categories: new Set(skills.map(({ category }) => category)).size,
  };
}

export function readRegistryCatalog(
  manifest: RegistryManifest,
  bytes: Uint8Array,
  digest: string,
) {
  const expected = manifest.artifacts[0];
  if (bytes.byteLength !== expected.size || digest !== expected.sha256)
    throw new Error("Invalid catalog checksum or size.");
  const { skills } = catalogSchema.parse(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
  );
  const actual = catalogStatistics(skills);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.statistics))
    throw new Error("Catalog statistics do not match.");
  return skills;
}

export const registrySorts = [
  "relevance",
  "name",
  "name-desc",
  "indexed",
  "stars",
] as const;
export const registryRelationships = [
  "Not imported",
  "Imported",
  "Already available",
  "Different revision available",
  "Conflict",
  "Unknown",
] as const;
export type RegistryRelationship = (typeof registryRelationships)[number];
export type RegistrySort = (typeof registrySorts)[number];
export type RegistrySelection = { id: string; commit: string };
export type RegistrySearchRow = CatalogSkill & {
  relationship: RegistryRelationship;
  managedName?: string;
};
export type RegistryResults = {
  rows: RegistrySearchRow[];
  total: number;
  page: number;
  pages: number;
  facets: { categories: string[]; licenses: string[]; hasStars: boolean };
};
export type RegistryStatus = {
  state:
    | "Not synchronized"
    | "Synchronizing"
    | "Update available"
    | "Local index ready"
    | "Offline"
    | "Synchronization failed"
    | "Registry unavailable"
    | "Schema incompatible";
  alreadyCurrent?: boolean;
  manifest?: RegistryManifest;
  lastSynchronized?: string;
  diagnostic?: string;
  sourceConfigured: boolean;
  indexVersion: number;
};
