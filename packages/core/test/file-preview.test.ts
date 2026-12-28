import { expect, it } from "vitest";
import { classifyFile } from "@anything2context/core/file-preview";

it.each([
  ["cmake/CMakeLists.txt", "code", "cmake"],
  ["container/CONTAINERFILE", "code", "dockerfile"],
  ["config/.env.example", "code", "dotenv"],
  ["config/dev.env.example", "code", "dotenv"],
  ["LICENSE", "text", null],
  ["notes.MARKDOWN", "markdown", "markdown"],
  ["notes.mdx", "code", "mdx"],
  ["src/process.PYW", "code", "python"],
  ["src/validate.MTS", "code", "typescript"],
  ["data/schema.XSD", "code", "xml"],
  ["assets/logo.SVG", "code", "xml"],
  ["assets/icon.AVIF", "image", null],
  ["assets/package.tar.gz", "archive", null],
  ["assets/file.docx", "document", null],
  ["something.custom", "unknown", null],
])("classifies %s", (path, category, language) => {
  expect(classifyFile(path)).toMatchObject({ category, language });
});

it("uses MIME and shebang when the filename provides no language", () => {
  expect(
    classifyFile("settings", "application/json; charset=UTF-8").language,
  ).toBe("json");
  expect(
    classifyFile(
      "scripts/run",
      undefined,
      "#!/usr/bin/env -S python3 -u\nprint(1)",
    ).language,
  ).toBe("python");
  expect(classifyFile("data.custom", undefined, "\u00e9").category).toBe(
    "text",
  );
});
