import { expect, it } from "vitest";
import {
  assembleEnhancedSections,
  prepareMarkdownEnhancement,
  reviewMarkdownEnhancement,
} from "../src/markdown-enhancement.js";

const source =
  "# Project\n\n## Overview\n\nDescription.\n\n## Notes\n\nDetails.";

it("keeps heading bytes and blank sections outside the model's editable input", () => {
  const before =
    "# Project\r\n\r\n## Overview\r\n\r\nDescription.\r\n\r\n## Notes\r\n";
  const { sections, content } = prepareMarkdownEnhancement(
    before,
    { start: 0, end: before.length },
    "document",
  );
  expect(JSON.parse(content)).toEqual(["Description."]);
  expect(
    assembleEnhancedSections(before, sections, '["Short description."]'),
  ).toBe(before.replace("Description.", "Short description."));
  expect(
    assembleEnhancedSections(
      before,
      sections,
      '["Short description.", "More"]',
    ),
  ).toBeUndefined();
  expect(
    assembleEnhancedSections(before, sections, "Here is your summary."),
  ).toBeUndefined();
});
const review = (
  before: string,
  after: string,
  mode: "document" | "selection" = "document",
) =>
  reviewMarkdownEnhancement(
    before,
    after,
    { start: 0, end: before.length },
    mode,
  );

it.each([
  ["missing heading", source.replace("## Overview\n\n", "")],
  ["renamed heading", source.replace("## Overview", "## Summary")],
  ["different depth", source.replace("## Overview", "### Overview")],
  [
    "reordered headings",
    "# Project\n\n## Notes\n\nDetails.\n\n## Overview\n\nDescription.",
  ],
  ["added heading", source + "\n\n## Next steps"],
])("rejects a proposal with %s", (_, proposed) => {
  expect(review(source, proposed)).toHaveProperty("error");
});

it("accepts prose edits, identical Markdown, and heading-like text inside code", () => {
  const markdown = source + "\n\n~~~shell\n# Comment\n~~~\n";
  expect(review(markdown, markdown)).toEqual({ proposal: markdown });
  const revised = markdown
    .replace("Description.", "Brief description.")
    .replace("# Comment", "# Example");
  expect(review(markdown, revised)).toEqual({ proposal: revised });
  const crlf = markdown.replace(/\n/g, "\r\n");
  expect(review(markdown, crlf)).toEqual({ proposal: crlf });
});

it("accepts equivalent heading syntax and rejects changed inline link destinations", () => {
  const reformatted = source
    .replace("# Project", "Project\n=======")
    .replace("## Notes", "## Notes ##");
  expect(review(source, reformatted)).toEqual({ proposal: reformatted });
  expect(review("# [Project](/old)", "# [Project](/new)")).toHaveProperty(
    "error",
    expect.stringContaining("heading 1 differs"),
  );
});

it("unwraps only a complete Markdown fence around a valid full-document reply", () => {
  const proposed = source.replace("Description.", "Brief description.") + "\n";
  const wrapped = "~~~markdown\n" + proposed + "~~~";
  expect(review(source, wrapped)).toEqual({ proposal: proposed });
  expect(review(source, wrapped, "selection")).toHaveProperty("error");
  expect(
    review(source, wrapped.replace("## Notes", "### Notes")),
  ).toHaveProperty("error");
  expect(review(source, wrapped + "\nHere you go.")).toHaveProperty("error");
  expect(review(source, wrapped.slice(0, -3))).toHaveProperty("error");
});
