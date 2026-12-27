import { z } from "@/schema/validator";
import { contextProfiles } from "@/context/profiles";

export const contextFrontmatterSchema = z.looseObject({
  id: z.string().trim().min(1),
  type: z.literal("context"),
  scope: z.enum(["global", "workspace", "project", "folder", "task"]),
  profiles: z.array(z.enum(contextProfiles)).optional(),
  tags: z.array(z.string()).optional(),
  schema_version: z.literal(2),
  updated_at: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
});

export type ContextFrontmatter = z.infer<typeof contextFrontmatterSchema>;

export function migrateContextFrontmatter(metadata: unknown): unknown {
  if (
    !metadata ||
    typeof metadata !== "object" ||
    !("schema_version" in metadata)
  )
    return metadata;
  if (metadata.schema_version !== 1 && metadata.schema_version !== 2)
    return metadata;
  const migrated = { ...metadata, schema_version: 2 };
  if ("visibility" in migrated) delete migrated.visibility;
  return migrated;
}
