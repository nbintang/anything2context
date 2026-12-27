import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseContext } from "../src/index.js";

const fixture = readFileSync(
  new URL("./fixtures/context.md", import.meta.url),
  "utf8",
);

it("reads TaskFlow metadata and preserves the Markdown body", () => {
  const { frontmatter, body } = parseContext(fixture);

  expect(frontmatter).toEqual({
    id: "taskflow",
    type: "context",
    scope: "project",
    schema_version: 2,
    updated_at: "2026-12-01",
  });
  expect(body).toContain("# Project Context — TaskFlow");
  expect(body).toBe(fixture.split(/^---\r?\n/m)[2]);
});

it("accepts CRLF and an unquoted ISO date", () => {
  const input = fixture
    .replace('updated_at: "2026-12-01"', "updated_at: 2026-12-01")
    .replace(/\r?\n/g, "\r\n");
  const { frontmatter, body } = parseContext(`\uFEFF${input}`);

  expect(frontmatter.updated_at).toBe("2026-12-01");
  expect(body).toContain("\r\n# Project Context — TaskFlow\r\n");
});

it.each(["private", "shared", "public"])("migrates v1 %s metadata", (visibility) => {
  const source = fixture.replace("visibility: private", "visibility: " + visibility);
  expect(parseContext(source)).toEqual(parseContext(
    fixture.replace(/^visibility: private\r?\n/m, "").replace("schema_version: 1", "schema_version: 2"),
  ));
});

it.each([
  fixture.replace(/^schema_version: 1\r?\n/m, ""),
  fixture.replace("schema_version: 1", "schema_version: 3"),
])("rejects a missing or unsupported schema version", (input) => {
  expect(() => parseContext(input)).toThrow(/schema_version/);
});

it("requires frontmatter at the beginning of the document", () => {
  expect(() => parseContext(`# Untitled\n${fixture}`)).toThrow(
    /opening YAML frontmatter/,
  );
  expect(() => parseContext("---\nid: taskflow\n")).toThrow(
    /closing YAML frontmatter/,
  );
});

it("rejects duplicate YAML keys", () => {
  const input = fixture.replace(
    "visibility: private",
    "visibility: private\nvisibility: public",
  );
  expect(() => parseContext(input)).toThrow("Map keys must be unique");
});
