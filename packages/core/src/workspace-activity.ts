import { z } from "zod";

export const workspaceActivityLimit = 5;

const activitySchema = z.object({
  id: z.string(),
  kind: z.enum([
    "context-created",
    "context-updated",
    "context-deleted",
    "skill-imported",
    "skill-activated",
    "skill-deactivated",
    "project-initialized",
    "validation-completed",
  ]),
  timestamp: z.number().int().positive().max(8.64e15),
  project: z.object({ id: z.string(), name: z.string() }).optional(),
  subject: z.string().optional(),
});

export type WorkspaceActivity = z.infer<typeof activitySchema>;

export const workspaceActivityHistorySchema = z.object({
  schema_version: z.literal(1),
  entries: z.array(activitySchema).max(workspaceActivityLimit),
});
