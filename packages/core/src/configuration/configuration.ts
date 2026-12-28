import {
  parseConfigurationData,
  type ConfigurationFormat,
} from "@/configuration/toml";

export type Setting =
  string | number | boolean | null | Setting[] | { [key: string]: Setting };
export interface Configuration {
  schema_version: 1;
  inherit_global: boolean;
  settings: Record<string, Setting>;
  skills: Record<string, { enabled: boolean; version?: string }>;
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a mapping");
  return value as Record<string, unknown>;
}
export function parseConfiguration(
  source?: string,
  format?: ConfigurationFormat,
): Configuration {
  if (source === undefined) return readConfiguration({ schema_version: 1 });
  if (format) return readConfiguration(parseConfigurationData(source, format));
  let data: unknown;
  try {
    data = parseConfigurationData(source, "toml");
  } catch {
    data = parseConfigurationData(source, "yaml");
  }
  return readConfiguration(data);
}

export function readConfiguration(input: unknown): Configuration {
  const data = object(input);
  if (data.schema_version !== 1)
    throw new Error("Unsupported config schema_version");
  if (
    data.inherit_global !== undefined &&
    typeof data.inherit_global !== "boolean"
  )
    throw new Error("inherit_global must be boolean");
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
    const table = object(value);
    if (![null, Object.prototype].includes(Object.getPrototypeOf(table)))
      throw new Error("Expected a plain configuration value.");
    for (const [key, child] of Object.entries(table)) {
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
