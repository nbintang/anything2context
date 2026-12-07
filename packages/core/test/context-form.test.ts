import { describe, expect, it } from "vitest";
import { readContextForm } from "../src/context-form/index.js";

describe("context form", () => {
  it("reads the init placeholders and patches only edited Markdown sections", () => {
    const body = [
      "# Project Context",
      "",
      "<!-- Keep exactly. -->",
      "",
      "## Tech Stack",
      "",
      "- Runtime:",
      "- Language: TypeScript",
      "- Framework:",
      "- Package manager:",
      "",
      "## Conventions",
      "",
      "- ",
      "",
      "## Commands",
      "",
      "```bash",
      "# build / test / lint",
      "```",
      "",
      "## AI Agent Instructions",
      "",
      "- Keep this line.",
      "",
    ].join("\r\n");
    const form = readContextForm(body);
    expect(form.unsupported).toEqual([]);
    expect(form.values.stack).toEqual(["", "TypeScript", "", ""]);
    expect(form.values.commands).toEqual(["", "", ""]);
    expect(form.apply(form.values)).toBe(body);

    const edited = form.apply({ commands: ["pnpm build", "pnpm test", ""] });
    expect(edited).toBe(
      body.replace(
        "```bash\r\n# build / test / lint\r\n```",
        "- Build: `pnpm build`\r\n- Test: `pnpm test`",
      ),
    );
    expect(readContextForm(edited).values.commands).toEqual([
      "pnpm build",
      "pnpm test",
      "",
    ]);
  });

  it("inserts missing sections and recognizes actual top-level headings", () => {
    const body =
      "# Notes\n\n```md\n## Restrictions\n```\n\n> ## Restrictions\n";
    const edited = readContextForm(body).apply({
      restrictions: ["Do not commit secrets"],
    });
    expect(edited).toBe(
      body + "\n## Restrictions\n\n- Do not commit secrets\n",
    );
    expect(readContextForm(edited).values.restrictions).toEqual([
      "Do not commit secrets",
    ]);
  });

  it("leaves duplicates, complex sections and incomplete fences untouched", () => {
    const body =
      "## Tech Stack\n\n- Runtime: Node.js\n\n## **Tech Stack**\n\n- Runtime: Bun\n\n" +
      "## Conventions\n\n- Parent\n  - Child\n\n## Commands\n\n```bash\npnpm test\n";
    const form = readContextForm(body);
    expect(form.unsupported).toEqual([
      "stack",
      "conventions",
      "restrictions",
      "commands",
    ]);
    expect(
      form.apply({
        stack: ["Deno"],
        conventions: ["Safe"],
        restrictions: ["New"],
        commands: ["pnpm build"],
      }),
    ).toBe(body);
  });

  it("round trips literal rules and backticks in commands", () => {
    const values = {
      stack: ["Node.js", "", "", "pnpm"],
      conventions: [
        "## Heading as text",
        "[ ] literal",
        "1. literal",
        "Use a_b & <x>",
      ],
      restrictions: ["---", "Leave * untouched"],
      commands: ["", "printf `text`", "`command`"],
    };
    const edited = readContextForm("").apply(values);
    expect(readContextForm(edited).unsupported).toEqual([]);
    expect(readContextForm(edited).values).toEqual(values);
  });

  it("fills an empty heading without rewriting surrounding content", () => {
    const body = "## Restrictions\n\n## Other\n\n<!-- Keep -->\n";
    const edited = readContextForm(body).apply({
      restrictions: ["Do not deploy"],
    });
    expect(edited).toBe(
      "## Restrictions\n\n- Do not deploy\n\n## Other\n\n<!-- Keep -->\n",
    );
  });
});
