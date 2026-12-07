import { fromMarkdown } from "mdast-util-from-markdown";

const contextFormSections = {
  stack: {
    heading: "Tech Stack",
    labels: ["Runtime", "Language", "Framework", "Package manager"],
  },
  conventions: { heading: "Conventions", labels: [] },
  restrictions: { heading: "Restrictions", labels: [] },
  commands: { heading: "Commands", labels: ["Build", "Test", "Lint"] },
} as const;

type Section = keyof typeof contextFormSections;
export type ContextFormValues = Record<Section, string[]>;
type Block = ReturnType<typeof fromMarkdown>["children"][number];
type Heading = Extract<Block, { type: "heading" }>;
type Inline = Heading["children"][number];
type Part = { values: string[]; range?: [number, number]; unsupported?: true };

const sections = Object.keys(contextFormSections) as Section[];

function headingText(children: Inline[]): string {
  return children
    .map((child) => {
      if (child.type === "text" || child.type === "inlineCode")
        return child.value;
      return "children" in child ? headingText(child.children) : "";
    })
    .join("");
}

function locate(body: string): Record<Section, Part> {
  const blocks = fromMarkdown(body).children;
  const last = blocks.at(-1);
  // An unfinished fence or HTML block can consume a new heading at EOF.
  const canAppend =
    (last?.type !== "code" && last?.type !== "html") ||
    fromMarkdown(body + "\n\n## Contextant form boundary").children.at(-1)
      ?.position?.start.offset ===
      body.length + 2;
  return Object.fromEntries(
    sections.map((section) => {
      const { heading, labels } = contextFormSections[section];
      const empty = labels.map(() => "");
      const headings = blocks.filter(
        (node): node is Heading =>
          node.type === "heading" &&
          node.depth === 2 &&
          headingText(node.children).trim().toLowerCase() ===
            heading.toLowerCase(),
      );
      const [match] = headings;
      if (!match)
        return [
          section,
          canAppend ? { values: empty } : { values: empty, unsupported: true },
        ];
      const end = match.position?.end.offset;
      const unsupported = { values: empty, unsupported: true };
      if (headings.length > 1 || end === undefined)
        return [section, unsupported];

      const content: Block[] = [];
      for (const block of blocks.slice(blocks.indexOf(match) + 1)) {
        if (block.type === "heading" && block.depth <= 2) break;
        content.push(block);
      }
      const [block] = content;
      if (!block) return [section, { values: empty, range: [end, end] }];
      if (content.length !== 1) return [section, unsupported];
      const start = block.position?.start.offset;
      const finish = block.position?.end.offset;
      if (start === undefined || finish === undefined)
        return [section, unsupported];
      const range = [start, finish];
      if (
        section === "commands" &&
        block.type === "code" &&
        block.lang === "bash" &&
        !block.meta &&
        block.value.trim() === "# build / test / lint"
      ) {
        return [section, { values: empty, range }];
      }
      if (block.type !== "list" || block.ordered) return [section, unsupported];

      const values = [...empty];
      const seen = new Set<number>();
      for (const item of block.children) {
        if (!item.children.length && labels.length === 0) continue;
        const [paragraph] = item.children;
        if (
          item.children.length !== 1 ||
          paragraph?.type !== "paragraph" ||
          item.position?.start.line !== item.position?.end.line
        )
          return [section, unsupported];
        const [text, code] = paragraph.children;
        if (text?.type !== "text") return [section, unsupported];
        if (labels.length === 0) {
          if (
            /^[-+*][ \t]+\[[ xX]\][ \t]/.test(
              body.slice(
                item.position?.start.offset,
                item.position?.end.offset,
              ),
            ) ||
            paragraph.children.length !== 1
          )
            return [section, unsupported];
          values.push(text.value);
          continue;
        }
        const colon = text.value.indexOf(":");
        const index = labels.findIndex(
          (label) => text.value.slice(0, colon) === label,
        );
        if (colon < 0 || index < 0 || seen.has(index))
          return [section, unsupported];
        const value = text.value.slice(colon + 1).trim();
        if (
          paragraph.children.length > 1 &&
          (section !== "commands" ||
            value ||
            paragraph.children.length !== 2 ||
            code?.type !== "inlineCode")
        )
          return [section, unsupported];
        values[index] = code?.type === "inlineCode" ? code.value : value;
        seen.add(index);
      }
      return [section, { values, range }];
    }),
  ) as Record<Section, Part>;
}

export function readContextForm(body: string) {
  const parts = locate(body);
  return {
    values: {
      stack: parts.stack.values,
      conventions: parts.conventions.values,
      restrictions: parts.restrictions.values,
      commands: parts.commands.values,
    },
    unsupported: sections.filter((section) => parts[section].unsupported),
    apply: (values: Partial<ContextFormValues>) =>
      applyContextForm(body, parts, values),
  };
}

function literal(text: string): string {
  return text
    .replace(/[\\`*_[\]<>&~]/g, "\\$&")
    .replace(/^(?:[#=+-]+|\d+[.)])(?=\s|$)/, (mark) =>
      /^\d/.test(mark)
        ? mark.slice(0, -1) + "\\" + mark.slice(-1)
        : "\\" + mark,
    );
}

function inlineCode(text: string): string {
  let length = 1;
  for (const [run] of text.matchAll(/`+/g)) {
    length = Math.max(length, run.length + 1);
  }
  const fence = "`".repeat(length);
  const padding = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return fence + padding + text + padding + fence;
}

function applyContextForm(
  body: string,
  parts: Record<Section, Part>,
  values: Partial<ContextFormValues>,
): string {
  const eol = body.match(/\r\n|\n|\r/)?.[0] ?? "\n";
  const gap = eol + eol;
  const additions: string[] = [];
  const edits: { range: [number, number]; content: string }[] = [];

  for (const section of sections) {
    const part = parts[section];
    const input = values[section];
    if (part.unsupported || !input) continue;
    const { heading, labels } = contextFormSections[section];
    const entered = input.map((value) => value.replace(/[\r\n]+/g, " ").trim());
    const next = labels.length
      ? labels.map((_, index) => entered[index] ?? "")
      : entered.filter(Boolean);
    if (
      next.length === part.values.length &&
      next.every((value, index) => value === part.values[index])
    )
      continue;
    const content = next
      .flatMap((value, index) => {
        if (!value) return [];
        const label = labels[index];
        const rendered =
          section === "commands" ? inlineCode(value) : literal(value);
        return [label ? `- ${label}: ${rendered}` : `- ${rendered}`];
      })
      .join(eol);
    if (part.range) {
      const [start, end] = part.range;
      edits.push({
        range: part.range,
        content: start === end && content ? gap + content : content,
      });
    } else if (content) {
      additions.push(`## ${heading}${gap}${content}`);
    }
  }
  for (const {
    range: [start, end],
    content,
  } of edits.sort((a, b) => b.range[0] - a.range[0])) {
    body = body.slice(0, start) + content + body.slice(end);
  }
  if (!additions.length) return body;
  const appended = additions.join(gap) + eol;
  const separator =
    !body || body.endsWith(gap) ? "" : body.endsWith(eol) ? eol : gap;
  return body + separator + appended;
}
