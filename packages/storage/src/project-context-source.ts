import { readContextSource } from "@contextant/core";

export function projectContextId(name: string) {
  return name.slice("context/".length, -".md".length);
}

export function readProjectContextSource(
  bytes: Uint8Array,
  name: string,
  modifiedAt: Date,
) {
  const source = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes);
  if (source.includes("\0")) throw new Error("Unexpected NUL in Markdown");

  const parsed = readContextSource(
    source,
    name.startsWith("context/")
      ? {
          id: projectContextId(name),
          type: "context",
          scope: "project",
          visibility: "private",
          schema_version: 1,
          updated_at: modifiedAt.toISOString(),
        }
      : undefined,
  );
  if (parsed.document.frontmatter.scope !== "project")
    throw new Error("Expected project scope");
  return { source, ...parsed };
}
