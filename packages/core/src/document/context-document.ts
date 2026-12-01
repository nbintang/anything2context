import type { ContextFrontmatter } from "../schema/context-frontmatter.js";

export interface ContextDocument {
  readonly frontmatter: Readonly<ContextFrontmatter>;
  readonly body: string;
}
