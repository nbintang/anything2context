import { z } from "zod";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "./skill-paths.js";
import { skillNamePattern } from "./skills.js";

export const registryId = "anything2context-open-registry";
export const registrySchemaVersion = 1;
export const maxCatalogBytes = 64 * 1024 * 1024;
export const maxRegistryManifestBytes = 16 * 1024;
export const maxCatalogEntries = 50_000;
export const githubRepository = /^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}$/i;
export const gitCommit = /^[a-f0-9]{40}$/;
export const sha256 = /^[a-f0-9]{64}$/;
export const registryCategories = [
  "Development",
  "Frontend",
  "Backend",
  "Design",
  "Testing",
  "Security",
  "DevOps",
  "Documentation",
  "Data",
  "Database",
  "Automation",
  "Productivity",
  "Other",
] as const;

export function normalizeRepository(value: string) {
  const repository = value.toLowerCase();
  return githubRepository.test(repository) &&
    !repository.endsWith(".git") &&
    repository.split("/").every((part) => !isUnsafeArchiveSegment(part))
    ? repository
    : undefined;
}

export function registryPackagePath(value: string) {
  return (
    value === "" ||
    (value.length <= 512 &&
      value
        .split("/")
        .every(
          (segment) =>
            !isUnsafeArchiveSegment(segment) &&
            !isExcludedArchiveSegment(segment) &&
            !/\p{C}/u.test(segment),
        ))
  );
}

export function catalogId(repositoryId: number, packagePath: string) {
  return "github:" + repositoryId + ":" + packagePath;
}

const count = z.number().int().nonnegative();
const time = z.iso.datetime();
const cleanText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(
      (value) => value === value.trim() && !/\p{C}/u.test(value),
      "Invalid metadata characters",
    );
const license = cleanText(256).nullable();

export const catalogSkillSchema = z
  .strictObject({
    id: z.string().min(1).max(560),
    name: z
      .string()
      .max(64)
      .regex(skillNamePattern)
      .refine(
        (name) =>
          !isUnsafeArchiveSegment(name) && !isExcludedArchiveSegment(name),
      ),
    displayName: cleanText(128).optional(),
    description: cleanText(1024),
    category: z.enum(registryCategories),
    categorySource: z.enum(["manifest", "registry", "curated"]),
    tags: z.array(cleanText(80)).max(20),
    packageLicense: license,
    repositoryLicense: license,
    fileCount: count.min(1).max(5000),
    packageBytes: count.max(64 * 1024 * 1024),
    manifestDigest: z.string().regex(sha256),
    repositoryStars: count.optional(),
    repositoryUpdatedAt: time.optional(),
    indexedAt: time,
    source: z.strictObject({
      provider: z.literal("github"),
      repositoryId: count.min(1),
      repository: z.string().regex(githubRepository),
      repositoryUrl: z.string().max(180),
      packagePath: z.string().max(512).refine(registryPackagePath),
      manifestPath: z.string().max(521),
      commit: z.string().regex(gitCommit),
      archived: z.boolean(),
    }),
  })
  .refine(({ id, source }) => {
    const {
      repository,
      repositoryId,
      repositoryUrl,
      packagePath,
      manifestPath,
    } = source;
    return (
      normalizeRepository(repository) === repository &&
      id === catalogId(repositoryId, packagePath) &&
      repositoryUrl === "https://github.com/" + repository &&
      manifestPath === (packagePath ? packagePath + "/" : "") + "SKILL.md"
    );
  }, "Inconsistent GitHub package identity");

export type CatalogSkill = z.infer<typeof catalogSkillSchema>;

export const catalogSchema = z
  .strictObject({
    schemaVersion: z.literal(registrySchemaVersion),
    skills: z.array(catalogSkillSchema).max(maxCatalogEntries),
  })
  .refine(
    ({ skills }) => new Set(skills.map(({ id }) => id)).size === skills.length,
    "Duplicate catalog identity",
  );

export function catalogStatistics(skills: readonly CatalogSkill[]) {
  return {
    skills: skills.length,
    repositories: new Set(skills.map(({ source }) => source.repositoryId)).size,
    categories: new Set(skills.map(({ category }) => category)).size,
  };
}

export const registryManifestSchema = z
  .strictObject({
    schemaVersion: z.literal(registrySchemaVersion),
    registryId: z.enum([registryId, "contextant-open-registry"]),
    generatedAt: time,
    catalogVersion: z.string().regex(sha256),
    statistics: z.strictObject({
      skills: count.max(maxCatalogEntries),
      repositories: count.max(maxCatalogEntries),
      categories: count.max(registryCategories.length),
    }),
    artifacts: z.tuple([
      z.strictObject({
        path: z.string().max(100),
        sha256: z.string().regex(sha256),
        size: count.min(1).max(maxCatalogBytes),
      }),
    ]),
  })
  .refine(
    ({ catalogVersion, artifacts: [artifact] }) =>
      artifact.path === "snapshots/" + catalogVersion + "/catalog.json" &&
      artifact.sha256 === catalogVersion,
    "Invalid catalog artifact",
  );

export type RegistryManifest = z.infer<typeof registryManifestSchema>;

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
