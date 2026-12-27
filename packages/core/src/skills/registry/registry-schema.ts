import { z } from "@/schema/validator";
import {
  isExcludedArchiveSegment,
  isUnsafeArchiveSegment,
} from "@/skills/archive/path-policy";
import { skillNamePattern } from "@/skills/skill-document";
import {
  catalogId,
  gitCommit,
  githubRepository,
  normalizeRepository,
  registryPackagePath,
} from "@/skills/registry/repository";

export const registryId = "anything2context-open-registry";
export const registrySchemaVersion = 1;
export const maxCatalogBytes = 64 * 1024 * 1024;
export const maxRegistryManifestBytes = 16 * 1024;
export const maxCatalogEntries = 50_000;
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
