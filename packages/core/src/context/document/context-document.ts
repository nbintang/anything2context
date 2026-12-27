import type { ContextFrontmatter } from "@/context/document/context-frontmatter";

export interface ContextDocument {
  readonly frontmatter: Readonly<ContextFrontmatter>;
  readonly body: string;
}
