import { parseYaml } from "../config.js";

export function isPrivateMarkdown(source: string): boolean {
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(source);
  if (!opening) return false;
  const header = source.slice(opening[0].length);
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(header);
  if (!closing) {
    if (/^\s*visibility\s*:/m.test(header))
      throw new Error("Unclosed visibility metadata.");
    return false;
  }
  const metadata = parseYaml(header.slice(0, closing.index));
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return false;
  const visibility = (metadata as { visibility?: unknown }).visibility;
  if (visibility === undefined) return false;
  if (
    visibility !== "private" &&
    visibility !== "shared" &&
    visibility !== "public"
  )
    throw new Error("Invalid visibility metadata.");
  return visibility === "private";
}
