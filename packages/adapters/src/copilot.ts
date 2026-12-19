import { renderContextMarkdown } from "@contextant/core";
import type { ExportAdapter } from "./agents-md.js";
export const copilot: ExportAdapter = {
  id: "copilot",
  render: (resolved) => [
    {
      path: ".github/copilot-instructions.md",
      content: `# Context\n\n${renderContextMarkdown(resolved)}\n`,
    },
  ],
};
