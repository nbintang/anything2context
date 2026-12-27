import { parseYaml } from "@/configuration/yaml";
import { frontmatterOpening } from "@/context/document/parse-context";

// Historical backup manifests and third-party registry sources use the old field.
export function legacyPrivateMarkdown(source: string, defaultPrivate = false) {
  const opening = frontmatterOpening.exec(source);
  if (!opening) return defaultPrivate;
  const header = source.slice(opening[0].length);
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(header);
  if (!closing) {
    if (/^\s*visibility\s*:/m.test(header))
      throw new Error("Unclosed visibility metadata.");
    return defaultPrivate;
  }
  const metadata = parseYaml(header.slice(0, closing.index));
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
    return defaultPrivate;
  const visibility = (metadata as { visibility?: unknown }).visibility;
  if (visibility === undefined) return defaultPrivate;
  if (
    visibility !== "private" &&
    visibility !== "shared" &&
    visibility !== "public"
  )
    throw new Error("Invalid visibility metadata.");
  return visibility === "private";
}
