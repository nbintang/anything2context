import { z } from "@/schema/validator";

const projectId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const project = z.strictObject({
  id: projectId,
  name: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[^\p{Cc}]+$/u),
  originalPath: z.string().max(4096),
});
const checksum = z.string().regex(/^[a-f0-9]{64}$/);
const backupManifestFields = z.strictObject({
  format: z.enum(["anything2context-backup", "contextant-backup"]),
  app_version: z.string().min(1).max(128),
  backup_type: z.enum(["project", "full"]),
  created_at: z.iso.datetime(),
  complete: z.boolean(),
  includes_credentials: z.literal(false),
  projects: z.array(project).max(5000),
  unavailable: z
    .array(project.extend({ reason: z.string().max(512) }))
    .max(5000),
  categories: z.array(z.string().max(128)).max(32),
  excluded: z.array(z.string().max(128)).max(32),
  warnings: z.array(z.string().max(2048)).max(5000),
  dependencies: z
    .array(
      z.strictObject({
        project: projectId,
        pin: z
          .string()
          .regex(/^[a-z0-9][a-z0-9-]*@[0-9]+\.[0-9]+\.[0-9]+$/)
          .max(256),
        status: z.enum(["included", "omitted", "unavailable"]),
      }),
    )
    .max(5000),
  directories: z.array(z.string().min(1).max(1024)).max(5000).default([]),
  omitted_paths: z.array(z.string().min(1).max(1024)).max(5000).default([]),
  files: z
    .array(
      z.strictObject({
        path: z.string().min(1).max(1024),
        bytes: z.number().int().min(0),
        sha256: checksum,
        executable: z.number().int().min(0).max(0o111),
        mtime: z.number().int().min(0).max(253402300799999),
      }),
    )
    .max(5000),
});

export const backupManifestSchema = z
  .discriminatedUnion("schema_version", [
    backupManifestFields.extend({
      schema_version: z.literal(1),
      includes_private: z.boolean(),
      compatibility: z.enum([
        "anything2context-backup/1",
        "contextant-backup/1",
      ]),
    }),
    backupManifestFields.extend({
      format: z.literal("anything2context-backup"),
      schema_version: z.literal(2),
      compatibility: z.literal("anything2context-backup/2"),
    }),
    backupManifestFields.extend({
      format: z.literal("anything2context-backup"),
      schema_version: z.literal(3),
      compatibility: z.literal("anything2context-backup/3"),
    }),
    backupManifestFields.extend({
      format: z.literal("anything2context-backup"),
      schema_version: z.literal(4),
      compatibility: z.literal("anything2context-backup/4"),
    }),
  ])
  .refine(
    ({ format, compatibility, schema_version }) =>
      compatibility === format + "/" + schema_version,
  );

export const backupOptionsSchema = z.strictObject({
  type: z.enum(["project", "full"]),
  project: projectId.optional(),
  includeEnhancementHistory: z.boolean().optional(),
  includeDependencies: z.boolean().optional(),
  includeInstructions: z.boolean().optional(),
  allowPartial: z.boolean().optional(),
});
export const restoreOptionsSchema = z.strictObject({
  mode: z.enum(["new", "fresh", "merge", "replace"]),
  includeInstructions: z.boolean().optional(),
  destinations: z.record(projectId, z.string().min(1).max(4096).nullable()),
  conflicts: z
    .record(z.string().max(1024), z.enum(["keep", "replace"]))
    .optional(),
});

export type BackupManifest = z.infer<typeof backupManifestSchema>;
export type BackupOptions = z.infer<typeof backupOptionsSchema>;
export type RestoreOptions = z.infer<typeof restoreOptionsSchema>;
