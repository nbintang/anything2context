import { parse, stringify } from "yaml";

export function parseYaml(source: string): unknown {
  return parse(source, { maxAliasCount: 0, prettyErrors: false });
}
export function serializeYaml(value: unknown): string {
  return stringify(value);
}
