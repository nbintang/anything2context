import { z } from "@/schema/validator";

const edits = z.array(z.string().regex(/\S/));
export const enhancementOutput = z.strictObject({
  edits,
  summary: z.string(),
  recommendations: z.array(z.string()),
  warnings: z.array(z.string()),
  conflicts: z.array(z.string()),
});
export type EnhancementOutput = z.infer<typeof enhancementOutput>;
