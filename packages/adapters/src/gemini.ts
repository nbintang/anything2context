import { renderContextMarkdown } from "@contextant/core";
import type { ExportAdapter } from "./agents-md.js";
export const gemini: ExportAdapter = {
  id: "gemini",
  render: (resolved) => [
    {
      path: "GEMINI.md",
      content: `# Context\n\n${renderContextMarkdown(resolved)}\n`,
    },
  ],
};
