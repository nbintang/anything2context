import { expect, it } from "vitest";
import { parseContext, resolveProjectContext } from "../src/index.js";

const projectMarkdown = `---
id: overview
type: context
scope: project
visibility: private
schema_version: 1
updated_at: 2026-12-01
---
# Overview
`;

it("resolves project documents in order and keeps their visibility and Markdown", () => {
  const overview = parseContext(projectMarkdown);
  const architecture = parseContext(
    projectMarkdown
      .replace("id: overview", "id: architecture")
      .replace("visibility: private", "visibility: shared")
      .replace("# Overview", "# Architecture"),
  );
  const input = [architecture, overview];
  const resolved = resolveProjectContext(input);

  input.reverse();
  expect(resolved.documents).toEqual([architecture, overview]);
});

it("rejects non-project scope", () => {
  const global = parseContext(
    projectMarkdown.replace("scope: project", "scope: global"),
  );
  expect(() => resolveProjectContext([global])).toThrow(/project scope/);
});

it("rejects duplicate document IDs", () => {
  const first = parseContext(projectMarkdown);
  const second = parseContext(
    projectMarkdown.replace("# Overview", "# Architecture"),
  );
  expect(() => resolveProjectContext([first, second])).toThrow(
    /duplicate document IDs/,
  );
});

it("resolves an empty project layer", () => {
  expect(resolveProjectContext([])).toEqual({ documents: [] });
});
