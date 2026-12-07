import type { ResolvedContext } from "../layering/resolve-project-context.js";

const SECTION_SEPARATOR = "\n\n---\n\n";

/**
 * Gabungkan body semua dokumen konteks menjadi satu Markdown.
 * Dipakai adapter yang menulis satu file (AGENTS.md, CLAUDE.md).
 */
export function renderContextMarkdown(resolved: ResolvedContext): string {
  const bodies = resolved.documents
    .map((document) => document.body.trim())
    .filter((body) => body.length > 0);

  return bodies.join(SECTION_SEPARATOR);
}
