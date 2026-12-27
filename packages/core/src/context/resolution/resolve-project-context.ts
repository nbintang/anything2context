import type { ContextDocument } from "@/context/document/context-document";

export interface ResolvedContext {
  readonly documents: readonly ContextDocument[];
}

export function resolveProjectContext(
  documents: readonly ContextDocument[],
): ResolvedContext {
  return resolveSingleLayer(documents, "project");
}

export function resolveGlobalContext(
  documents: readonly ContextDocument[],
): ResolvedContext {
  return resolveSingleLayer(documents, "global");
}

function resolveSingleLayer(
  documents: readonly ContextDocument[],
  scope: "global" | "project",
): ResolvedContext {
  const ids = new Set<string>();

  for (const { frontmatter } of documents) {
    if (frontmatter.scope !== scope) {
      throw new Error(`Context requires documents with ${scope} scope`);
    }
    if (ids.has(frontmatter.id)) {
      throw new Error("Context contains duplicate document IDs");
    }
    ids.add(frontmatter.id);
  }

  return { documents: [...documents] };
}
