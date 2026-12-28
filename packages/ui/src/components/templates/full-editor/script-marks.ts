import type { Mark } from "@tiptap/core";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";

function withMarkdown(mark: Mark, tag: "sub" | "sup") {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const pattern = new RegExp(`^${open}([\\s\\S]*?)${close}`, "i");

  return mark.extend({
    markdownTokenizer: {
      name: mark.name,
      level: "inline",
      start: (source) => source.toLowerCase().indexOf(open),
      tokenize(source, _tokens, lexer) {
        const match = pattern.exec(source);
        if (!match?.[1]) return undefined;
        return {
          type: mark.name,
          raw: match[0],
          tokens: lexer.inlineTokens(match[1]),
        };
      },
    },
    parseMarkdown(token, helpers) {
      return helpers.applyMark(
        mark.name,
        helpers.parseInline(token.tokens ?? []),
      );
    },
    renderMarkdown(node, helpers) {
      return `${open}${helpers.renderChildren(node)}${close}`;
    },
    markdownOptions: { htmlReopen: { open, close } },
  });
}

export const scriptMarks = [
  withMarkdown(Subscript, "sub"),
  withMarkdown(Superscript, "sup"),
];
