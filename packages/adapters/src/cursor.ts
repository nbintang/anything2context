import type { ResolvedContext } from "@contextant/core";
import type { ExportAdapter, FileOutput } from "./agents-md.js";

function kebabCase(id: string): string {
  return (
    id
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "context"
  );
}

export const cursor: ExportAdapter = {
  id: "cursor",
  render(resolved: ResolvedContext): FileOutput[] {
    return resolved.documents.map((document) => ({
      path: `.cursor/rules/${kebabCase(document.frontmatter.id)}.mdc`,
      content: [
        "---",
        "description: Contextant exported context",
        "alwaysApply: true",
        "---",
        "",
        document.body.trim(),
        "",
      ].join("\n"),
    }));
  },
};
