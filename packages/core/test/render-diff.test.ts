import { describe, expect, it } from "vitest";
import { applyTextChanges, renderDiff, textChanges } from "../src/index.js";

describe("renderDiff", () => {
  it("returns empty string for identical input", () => {
    expect(renderDiff("a\nb\n", "a\nb\n")).toBe("");
  });

  it("renders additions and deletions", () => {
    const diff = renderDiff("one\ntwo\nthree\n", "one\n2\nthree\nfour\n");
    expect(diff).toContain("@@");
    expect(diff).toContain("-two");
    expect(diff).toContain("+2");
    expect(diff).toContain("+four");
    expect(diff).toContain(" three");
    expect(diff).toContain(" one\n-two\n+2\n three");
  });

  it("collapses long equal runs with ...", () => {
    const oldLines = Array.from({ length: 30 }, (_, i) => `line${i}`);
    const newLines = [...oldLines];
    newLines[0] = "changed";
    newLines[29] = "changed-end";
    const diff = renderDiff(oldLines.join("\n"), newLines.join("\n"), 2);
    expect(diff).toContain("...");
    expect(diff.match(/@@ -/g)!.length).toBe(2);
    expect(diff).toContain(" line27\n line28\n-line29\n+changed-end");
  });

  it("handles empty old content (new file)", () => {
    const diff = renderDiff("", "hello\nworld\n");
    expect(diff).toContain("+hello");
    expect(diff).toContain("+world");
  });
});

it("applies independent replacements without changing unselected bytes", () => {
  const before = "Old\r\nKeep\r\nDelete this";
  const after = "New\r\nKeep\r\n";
  const changes = textChanges(before, after);
  expect(changes).toHaveLength(2);
  expect(applyTextChanges(before, changes)).toBe(after);
  expect(applyTextChanges(before, changes.slice(0, 1))).toBe(
    "New\r\nKeep\r\nDelete this",
  );
});
