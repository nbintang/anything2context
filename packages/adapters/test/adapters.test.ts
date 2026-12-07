import { describe, expect, it } from "vitest";
import { resolveProjectContext, type ContextDocument } from "@contextant/core";
import { agentsMd, claudeMd, cursor, exportAdapters } from "../src/index.js";

const documents: ContextDocument[] = [
  {
    frontmatter: {
      id: "demo-app",
      type: "context",
      scope: "project",
      visibility: "private",
      schema_version: 1,
      updated_at: "2026-12-07",
    },
    body: "# Demo\n\nUse pnpm test.\n",
  },
  {
    frontmatter: {
      id: "Team Rules",
      type: "context",
      scope: "project",
      tags: ["rules"],
      visibility: "shared",
      schema_version: 1,
      updated_at: "2026-12-07T10:00:00+07:00",
    },
    body: "## Rules\n\nNo any types.\n",
  },
];

const resolved = resolveProjectContext(documents);

describe("agents-md adapter", () => {
  it("renders AGENTS.md with all document bodies", () => {
    const [file] = agentsMd.render(resolved);
    expect(file!.path).toBe("AGENTS.md");
    expect(file!.content).toMatchSnapshot();
  });
});

describe("claude-md adapter", () => {
  it("renders CLAUDE.md", () => {
    const [file] = claudeMd.render(resolved);
    expect(file!.path).toBe("CLAUDE.md");
    expect(file!.content).toMatchSnapshot();
  });
});

describe("cursor adapter", () => {
  it("renders one .mdc rule per document with kebab-case ids", () => {
    const files = cursor.render(resolved);
    expect(files.map((file) => file.path)).toEqual([
      ".cursor/rules/demo-app.mdc",
      ".cursor/rules/team-rules.mdc",
    ]);
    for (const file of files) {
      expect(file.content).toContain("alwaysApply: true");
    }
    expect(files[0]!.content).toMatchSnapshot();
  });
});

describe("adapter registry", () => {
  it("has unique ids", () => {
    expect(new Set(exportAdapters.map((a) => a.id)).size).toBe(
      exportAdapters.length,
    );
  });
});
