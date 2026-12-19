import { parse, stringify } from "yaml";

export type Setting =
  string | number | boolean | null | Setting[] | { [key: string]: Setting };
export interface Configuration {
  schema_version: 1;
  inherit_global: boolean;
  targets: string[];
  settings: Record<string, Setting>;
  skills: Record<string, { enabled: boolean; version?: string }>;
}

export function parseYaml(source: string): unknown {
  return parse(source, { maxAliasCount: 0, prettyErrors: false });
}
export function serializeYaml(value: unknown): string {
  return stringify(value);
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a mapping");
  return value as Record<string, unknown>;
}
export function parseConfiguration(source?: string): Configuration {
  const data =
    source === undefined ? { schema_version: 1 } : object(parseYaml(source));
  if (data.schema_version !== 1)
    throw new Error("Unsupported config schema_version");
  if (
    data.inherit_global !== undefined &&
    typeof data.inherit_global !== "boolean"
  )
    throw new Error("inherit_global must be boolean");
  const targets = data.targets ?? [];
  if (!Array.isArray(targets) || targets.some((v) => typeof v !== "string"))
    throw new Error("targets must be strings");
  const settings = object(data.settings ?? {});
  function validate(value: unknown): void {
    if (
      value === null ||
      ["string", "boolean", "number"].includes(typeof value)
    )
      return;
    if (Array.isArray(value)) {
      value.forEach(validate);
      return;
    }
    for (const [key, child] of Object.entries(object(value))) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        throw new Error("Unsafe configuration key");
      validate(child);
    }
  }
  validate(settings);
  const skills: Configuration["skills"] = Object.create(null);
  for (const [name, raw] of Object.entries(object(data.skills ?? {}))) {
    const skill = object(raw);
    if (
      typeof skill.enabled !== "boolean" ||
      (skill.version !== undefined && typeof skill.version !== "string")
    )
      throw new Error("Invalid skill activation");
    skills[name] = {
      enabled: skill.enabled,
      ...(typeof skill.version === "string" ? { version: skill.version } : {}),
    };
  }
  return {
    schema_version: 1,
    inherit_global: data.inherit_global !== false,
    targets: targets as string[],
    settings: settings as Configuration["settings"],
    skills,
  };
}

export function mergeSettings(
  base: Record<string, Setting>,
  override: Record<string, Setting>,
): Record<string, Setting> {
  const result = Object.assign(Object.create(null), base) as Record<
    string,
    Setting
  >;
  for (const [key, value] of Object.entries(override)) {
    const previous = result[key];
    result[key] =
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      previous &&
      typeof previous === "object" &&
      !Array.isArray(previous)
        ? mergeSettings(previous, value)
        : value;
  }
  return result;
}
