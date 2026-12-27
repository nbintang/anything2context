import { legacyPrivateMarkdown } from "@anything2context/core";
import { decodeMarkdown } from "@/filesystem/archive-paths";

export function legacyPrivateBackupFile(category: string, bytes: Uint8Array) {
  if (category === "enhancement-history") return true;
  if (
    category === "context" ||
    category === "blocks" ||
    category === "templates"
  )
    return legacyPrivateMarkdown(decodeMarkdown(bytes), category === "context");
  return false;
}
