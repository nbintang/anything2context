import { parse } from "yaml";
import { contextFrontmatterSchema } from "../schema/context-frontmatter.js";
import type { ContextDocument } from "./context-document.js";

export function parseContext(markdown: string): ContextDocument {
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(markdown);
  if (!opening)
    throw new Error("Missing opening YAML frontmatter delimiter (---)");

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
    frontmatter: contextFrontmatterSchema.parse(metadata),
    body: afterOpening.slice(closing.index + closing[0].length),
  };
}
