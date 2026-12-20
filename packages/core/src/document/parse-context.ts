import { parse } from "yaml";
import {
  contextFrontmatterSchema,
  type ContextFrontmatter,
} from "../schema/context-frontmatter.js";
import type { ContextDocument } from "./context-document.js";

export const frontmatterOpening = /^\uFEFF?(?:[ \t]*\r?\n)*---[ \t]*\r?\n/;

export function readContextSource(
  markdown: string,
  fallback?: ContextFrontmatter,
): {
  document: ContextDocument;
  prefix: string;
} {
  const opening = frontmatterOpening.exec(markdown);
  if (!opening) {
    if (fallback) {
      const prefix = markdown.startsWith("\uFEFF") ? "\uFEFF" : "";
      return {
        prefix,
        document: {
          frontmatter: fallback,
          body: markdown.slice(prefix.length),
        },
      };
    }
    throw new Error("Missing opening YAML frontmatter delimiter (---)");
  }

  const afterOpening = markdown.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(afterOpening);
  if (!closing)
    throw new Error("Missing closing YAML frontmatter delimiter (---)");

  const yaml = afterOpening.slice(0, closing.index);
  const metadata: unknown = parse(yaml, {
    maxAliasCount: 0,
    prettyErrors: false,
  });

  return {
    prefix: markdown.slice(
      0,
      opening[0].length + closing.index + closing[0].length,
    ),
    document: {
      frontmatter: contextFrontmatterSchema.parse(metadata),
      body: afterOpening.slice(closing.index + closing[0].length),
    },
  };
}

export function parseContext(markdown: string): ContextDocument {
  return readContextSource(markdown).document;
}
