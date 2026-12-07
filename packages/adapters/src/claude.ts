import type { ResolvedContext } from "@contextant/core";
import { renderContextMarkdown } from "@contextant/core";
import type { ExportAdapter, FileOutput } from "./agents-md.js";

export const claudeMd: ExportAdapter = {
  id: "claude-md",
  render(resolved: ResolvedContext): FileOutput[] {
    const body = renderContextMarkdown(resolved);
    return [{ path: "CLAUDE.md", content: `# Context\n\n${body}\n` }];
  },
};
