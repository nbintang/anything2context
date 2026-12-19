import type { ExportAdapter } from "./agents-md.js";
import type { Resolution } from "@contextant/core";
import { agentsMd } from "./agents-md.js";
import { claudeMd } from "./claude.js";
import { cursor } from "./cursor.js";
import { gemini } from "./gemini.js";
import { copilot } from "./copilot.js";

export type { ExportAdapter, FileOutput } from "./agents-md.js";
export { agentsMd } from "./agents-md.js";
export { claudeMd } from "./claude.js";
export { cursor } from "./cursor.js";
export { gemini } from "./gemini.js";
export { copilot } from "./copilot.js";

/** Registry adapter ekspor MVP, urutan ini jadi default `contextant export`. */
export const exportAdapters: readonly ExportAdapter[] = [
  agentsMd,
  claudeMd,
  cursor,
  gemini,
  copilot,
];

/** Explicit agent capability setting avoids exporting global context twice. */
export function renderTargets(
  resolved: Resolution,
  targets: readonly string[],
  globalExport = false,
) {
  if (
    targets.some((id) => !exportAdapters.some((adapter) => adapter.id === id))
  )
    throw new Error("Target tidak dikenal");
  const globalTargets = resolved.settings.agent_global_targets;
  return exportAdapters
    .filter((adapter) => targets.includes(adapter.id))
    .flatMap((adapter) => {
      const documents =
        !globalExport &&
        Array.isArray(globalTargets) &&
        globalTargets.includes(adapter.id)
          ? resolved.documents.filter(
              (document) => document.frontmatter.scope !== "global",
            )
          : resolved.documents;
      return adapter.render({ documents });
    });
}
