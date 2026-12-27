import type { ResolvedContext } from "@/context/resolution/resolve-project-context";

const SECTION_SEPARATOR = "\n\n---\n\n";

/**
 * Gabungkan body semua dokumen konteks menjadi satu Markdown.
 * Dipakai tampilan resolusi dan perintah resolve.
 */
export function renderContextMarkdown(resolved: ResolvedContext): string {
  const bodies = resolved.documents
    .map((document) => document.body.trim())
    .filter((body) => body.length > 0);

  return bodies.join(SECTION_SEPARATOR);
}
