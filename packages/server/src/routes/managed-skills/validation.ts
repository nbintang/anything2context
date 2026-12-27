import { bodyLimit } from "hono/body-limit";
import { ContextStoreError } from "@anything2context/storage";

export function bad(message = "Invalid managed skills request."): never {
  throw new ContextStoreError(400, message);
}
export const jsonLimit = bodyLimit({ maxSize: 3 * 1024 * 1024 });
