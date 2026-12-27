import { z } from "@/schema/validator";
import { contextProfiles } from "@/context/profiles";

export const contextFrontmatterSchema = z.looseObject({
  id: z.string().trim().min(1),
  type: z.literal("context"),
  scope: z.enum(["global", "workspace", "project", "folder", "task"]),
  profiles: z.array(z.enum(contextProfiles)).optional(),
  tags: z.array(z.string()).optional(),
  visibility: z.enum(["private", "shared", "public"]),
  schema_version: z.literal(1),
  updated_at: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
});

export type ContextFrontmatter = z.infer<typeof contextFrontmatterSchema>;
