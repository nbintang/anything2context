import type { ContextDocument } from "../document/context-document.js";

export interface ResolvedContext {
  readonly documents: readonly ContextDocument[];
}

export function resolveProjectContext(
  documents: readonly ContextDocument[],
): ResolvedContext {
  const ids = new Set<string>();

  for (const { frontmatter } of documents) {
    if (frontmatter.scope !== "project") {
      throw new Error("Project context requires documents with project scope");
    }
    if (ids.has(frontmatter.id)) {
      throw new Error("Project context contains duplicate document IDs");
    }
    ids.add(frontmatter.id);
  }

  return { documents: [...documents] };
}
