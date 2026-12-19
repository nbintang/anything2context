import { expect, it } from "vitest";
import {
  parseContext,
  resolveGlobalContext,
  resolveProjectContext,
} from "../src/index.js";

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

it("resolves global documents in order and preserves their visibility", () => {
  const first = parseContext(
    projectMarkdown.replace("scope: project", "scope: global"),
  );
  const second = parseContext(
    projectMarkdown
      .replace("scope: project", "scope: global")
      .replace("id: overview", "id: second")
      .replace("visibility: private", "visibility: shared"),
  );
  expect(resolveGlobalContext([second, first]).documents).toEqual([
    second,
    first,
  ]);
  expect(() => resolveGlobalContext([first, first])).toThrow(
    /duplicate document IDs/,
  );
  expect(() => resolveGlobalContext([parseContext(projectMarkdown)])).toThrow(
    /global scope/,
  );
  expect(resolveGlobalContext([])).toEqual({ documents: [] });
});
