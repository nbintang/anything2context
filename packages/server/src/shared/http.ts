import type { Context } from "hono";
import { requireContextPath } from "@/services/context";

export function getPath(c: Context): string {
  return requireContextPath(c.req.query("path"));
}
