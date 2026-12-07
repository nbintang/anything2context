import { describe, expect, it } from "vitest";
import { resolveProjectContext, type ContextDocument } from "../src/index.js";
import { renderContextMarkdown } from "../src/render/render-context.js";

function doc(id: string, body: string): ContextDocument {
  return {
    frontmatter: {
      id,
      type: "context",
      scope: "project",
      visibility: "private",
      schema_version: 1,
      updated_at: "2026-12-07",
    },
    body,
  };
}

describe("renderContextMarkdown", () => {
  it("joins bodies with separators in input order", () => {
    const resolved = resolveProjectContext([
      doc("a", "# A\n"),
      doc("b", "# B\n"),
    ]);
    expect(renderContextMarkdown(resolved)).toBe("# A\n\n---\n\n# B");
  });

  it("skips empty bodies", () => {
    const resolved = resolveProjectContext([
      doc("a", "# A\n"),
      doc("b", "  \n"),
    ]);
    expect(renderContextMarkdown(resolved)).toBe("# A");
  });
});
