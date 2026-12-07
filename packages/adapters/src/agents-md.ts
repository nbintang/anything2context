import type { ResolvedContext } from "@contextant/core";
import { renderContextMarkdown } from "@contextant/core";

export interface FileOutput {
  /** Path relatif terhadap root proyek, selalu memakai `/`. */
  readonly path: string;
  readonly content: string;
}

export interface ExportAdapter {
  readonly id: string;
  render(resolved: ResolvedContext): FileOutput[];
}

export const agentsMd: ExportAdapter = {
  id: "agents-md",
  render(resolved) {
    const body = renderContextMarkdown(resolved);
    return [{ path: "AGENTS.md", content: `# Context\n\n${body}\n` }];
  },
};
