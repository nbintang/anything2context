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

it("copy edits HabitDummy while retaining fenced examples, paths, commands and links byte for byte", () => {
  const before = [
    "# HabitDummy",
    "## Ikhtisar",
    "",
    "HabitDummy adalah aplikasi tiruan. Data awal di `data/dummy.json`.",
    "",
    "## Struktur folder",
    "```graphql",
    ".",
    "└── src/",
    "    └── app.js   # inisialisasi",
    "",
    "```",
    "",
    "## Model data",
    "```json",
    '{ "history": ["2026-12-17"] }',
    "",
    "```",
    "",
    "## Cara menjalankan",
    "",
    "- Jalankan `python3 -m http.server 8000`, lalu buka [aplikasi](http://localhost:8000).",
    "",
  ].join("\r\n");
  const range = { start: 0, end: before.length };
  const prepared = prepareMarkdownEnhancement(before, range, "document");
  expect(prepared.content).not.toContain("```graphql");
  expect(prepared.content).not.toContain("2026-12-17");
  expect(prepared.content).not.toContain("data/dummy.json");
  expect(prepared.content).not.toContain("python3 -m http.server 8000");
  expect(prepared.content).not.toContain("http://localhost:8000");
  const output = (JSON.parse(prepared.content) as string[]).map((section) =>
    section.replace("aplikasi tiruan", "aplikasi simulasi"),
  );
  const assembled = assembleEnhancedSections(before, prepared.sections, output);
  expect(assembled).toBe(
    before.replace("aplikasi tiruan", "aplikasi simulasi"),
  );
  expect(review(before, assembled!)).toEqual({ proposal: assembled });
});

it("rejects moved, duplicated and dropped protected markers", () => {
  const before = "Open `index.html` and read [the manual](./README.md).";
  const prepared = prepareMarkdownEnhancement(
    before,
    { start: 0, end: before.length },
    "selection",
  );
  const [fragment] = JSON.parse(prepared.content) as [string];
  const [first, second] = fragment.match(/\[\[CONTEXTANT_KEEP_\d+\]\]/g) ?? [];
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  for (const invalid of [
    fragment.replace(first!, ""),
    fragment + first,
    `${second} then ${first}`,
  ])
    expect(
      assembleEnhancedSections(before, prepared.sections, [invalid]),
    ).toBeUndefined();
});

it("omits code-only selections and protects code when the selection starts inside it", () => {
  const before = "Buka `index.html` untuk menjalankan aplikasi.";
  const start = before.indexOf("html");
  const end = before.indexOf("`", start);
  const codeOnly = prepareMarkdownEnhancement(
    before,
    { start, end },
    "selection",
  );
  expect(codeOnly.content).toBe("");
  const prepared = prepareMarkdownEnhancement(
    before,
    { start, end: before.length },
    "selection",
  );
  const [fragment] = JSON.parse(prepared.content) as [string];
  expect(fragment).not.toContain("html");
  const proposal = assembleEnhancedSections(before, prepared.sections, [
    fragment.replace("menjalankan", "membuka"),
  ]);
  expect(proposal).toBe(before.replace("menjalankan", "membuka"));
});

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
  const revised = markdown.replace("Description.", "Brief description.");
  expect(review(markdown, revised)).toEqual({ proposal: revised });
  expect(
    review(markdown, markdown.replace("# Comment", "# Example")),
  ).toHaveProperty("error");
  const crlf = markdown.replace(/\n/g, "\r\n");
  expect(review(markdown, crlf)).toEqual({ proposal: crlf });
});

it("keeps technical identifiers, commands, links and an explicit prohibition in a copy-edit fixture", () => {
  const source =
    "## Release\n\nUse Node.js 26. Run `pnpm test` in `packages/core`. Do not commit credentials. See [policy](./POLICY.md).";
  const rewritten =
    "## Release\n\nWith Node.js 26, run `pnpm test` in `packages/core`. Never commit credentials. Read the [policy](./POLICY.md).";
  expect(review(source, rewritten)).toEqual({ proposal: rewritten });
  expect(
    review(source, rewritten.replace("pnpm test", "npm test")),
  ).toHaveProperty("error");
  expect(
    review(source, rewritten.replace("./POLICY.md", "https://example.invalid")),
  ).toHaveProperty("error");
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
