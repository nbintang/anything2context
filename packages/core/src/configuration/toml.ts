import { parse, stringify } from "smol-toml";
import { parseYaml } from "@/configuration/yaml";
import { scanSecrets } from "@/security/scan-secrets";

export type ConfigurationFormat = "toml" | "yaml";

export function parseToml(source: string): Record<string, unknown> {
  return parse(source.replace(/^\uFEFF/, ""), { unsafeKeyBehaviour: "throw" });
}

export function parseConfigurationData(
  source: string,
  format: ConfigurationFormat,
): unknown {
  if (format === "yaml") return parseYaml(source);
  try {
    return parseToml(source);
  } catch {
    // Parser snippets can contain credentials.
    throw new Error("Invalid TOML configuration.");
  }
}

export function configurationHasSecrets(
  source: string,
  format: ConfigurationFormat,
): boolean {
  return (
    scanSecrets(source).length > 0 ||
    configurationValuesHaveSecrets(parseConfigurationData(source, format))
  );
}

export function configurationValuesHaveSecrets(value: unknown): boolean {
  if (typeof value === "string") return scanSecrets(value).length > 0;
  if (Array.isArray(value)) return value.some(configurationValuesHaveSecrets);
  return (
    value !== null &&
    typeof value === "object" &&
    Object.entries(value).some(
      ([key, child]) =>
        (typeof child === "string" &&
          scanSecrets(key + " = " + JSON.stringify(child)).length > 0) ||
        configurationValuesHaveSecrets(child),
    )
  );
}

export function serializeToml(value: Record<string, unknown>): string {
  function validate(entry: unknown, path: string): void {
    if (typeof entry === "string" || typeof entry === "boolean") return;
    if (
      typeof entry === "number" &&
      (!Number.isInteger(entry) || Number.isSafeInteger(entry))
    )
      return;
    if (Array.isArray(entry)) {
      entry.forEach((item, index) => validate(item, `${path}[${index}]`));
      return;
    }
    if (
      entry &&
      typeof entry === "object" &&
      [null, Object.prototype].includes(Object.getPrototypeOf(entry))
    ) {
      for (const [key, child] of Object.entries(entry)) {
        const field = path ? path + "." + key : key;
        if (["__proto__", "constructor", "prototype"].includes(key))
          throw new Error("Unsafe configuration key: " + field);
        if (child !== undefined) validate(child, field);
      }
      return;
    }
    throw new Error(
      "Value cannot be represented in TOML: " + (path || "<root>"),
    );
  }
  validate(value, "");
  const source = stringify(value);
  function checkRoundTrip(
    expected: unknown,
    actual: unknown,
    path: string,
  ): void {
    if (Object.is(expected, actual)) return;
    if (
      Array.isArray(expected) &&
      Array.isArray(actual) &&
      expected.length === actual.length
    ) {
      expected.forEach((entry, index) =>
        checkRoundTrip(entry, actual[index], `${path}[${index}]`),
      );
      return;
    }
    if (
      expected &&
      actual &&
      typeof expected === "object" &&
      typeof actual === "object" &&
      !Array.isArray(expected) &&
      !Array.isArray(actual)
    ) {
      const entries = Object.entries(expected).filter(
        ([, entry]) => entry !== undefined,
      );
      if (entries.length === Object.keys(actual).length) {
        const table = actual as Record<string, unknown>;
        for (const [key, entry] of entries)
          checkRoundTrip(entry, table[key], path ? path + "." + key : key);
        return;
      }
    }
    throw new Error(
      "Value cannot be represented in TOML: " + (path || "<root>"),
    );
  }
  checkRoundTrip(value, parseToml(source), "");
  return source;
}

export function convertYamlConfiguration(source: string, name: string): string {
  const data = parseYaml(source);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Expected a configuration mapping.");
  return serializeApplicationData(data as Record<string, unknown>, name);
}

export function serializeApplicationData(
  data: Record<string, unknown>,
  name: string,
): string {
  const fields = { ...data };
  if (name.startsWith("managed-skill-metadata/") || name === "metadata.toml") {
    const origin = fields.origin;
    if (origin && typeof origin === "object") {
      const values = { ...origin } as Record<string, unknown>;
      fields.origin = values;
      for (const key of ["packageLicense", "repositoryLicense"])
        if (values[key] === null) delete values[key];
    }
  }
  if (/(?:^|\/)(config|ai|providers)\.toml$/.test(name))
    for (const key of ["settings", "skills"])
      if (fields[key] === null) fields[key] = {};
  return serializeToml(fields);
}
