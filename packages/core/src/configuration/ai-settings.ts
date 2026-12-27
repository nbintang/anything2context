import { object, type Configuration } from "@/configuration/configuration";

export type AiPolicy = "disabled" | "local-only" | "ask" | "trusted";

function policy(value: unknown): AiPolicy {
  if (value === undefined) return "disabled";
  if (
    value === "disabled" ||
    value === "local-only" ||
    value === "ask" ||
    value === "trusted"
  )
    return value;
  throw new Error("Unknown AI privacy policy");
}

function config(settings: Configuration["settings"], global: boolean) {
  const ai = settings.ai === undefined ? {} : object(settings.ai);
  const allowed = global
    ? ["policy", "providers", "trusted", "provider", "model"]
    : ["policy", "provider", "model"];
  if (Object.keys(ai).some((key) => !allowed.includes(key)))
    throw new Error("Invalid AI setting for this scope");
  return ai;
}

function identifier(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(value)
  )
    throw new Error("Invalid provider ID");
  return value;
}

export function resolveAiSettings(
  globalSettings: Configuration["settings"],
  projectSettings: Configuration["settings"],
) {
  const global = config(globalSettings, true);
  const project = config(projectSettings, false);
  const globalPolicy = policy(global.policy);
  const projectPolicy =
    project.policy === undefined ? globalPolicy : policy(project.policy);
  const policies = [globalPolicy, projectPolicy];
  const providers =
    global.providers === undefined ? {} : object(global.providers);
  const trusted = global.trusted ?? [];
  if (!Array.isArray(trusted)) throw new Error("Invalid trusted provider list");
  trusted.forEach(identifier);
  const entries = Object.entries(providers).map(([key, value]) => {
    identifier(key);
    const entry = object(value);
    if (
      Object.keys(entry).some(
        (field) =>
          ![
            "endpoint",
            "credential_env",
            "streaming",
            "structured_models",
            "temperature",
            "max_output_tokens",
          ].includes(field),
      )
    )
      throw new Error("Invalid provider setting");
    if (typeof entry.endpoint !== "string")
      throw new Error("Missing provider endpoint");
    const url = new URL(entry.endpoint);
    // Pin plain HTTP localhost to loopback before sending credentials.
    if (url.protocol === "http:" && url.hostname === "localhost")
      url.hostname = "127.0.0.1";
    const local = ["127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))
    )
      throw new Error("Unsafe provider endpoint");
    if (entry.streaming !== undefined && typeof entry.streaming !== "boolean")
      throw new Error("Invalid streaming preference");
    const structuredModels = entry.structured_models ?? [];
    if (!Array.isArray(structuredModels))
      throw new Error("Invalid structured model list");
    const temperature = entry.temperature;
    if (
      temperature !== undefined &&
      (typeof temperature !== "number" ||
        !Number.isFinite(temperature) ||
        temperature < 0 ||
        temperature > 2)
    )
      throw new Error("Invalid AI temperature");
    const maxOutputTokens = entry.max_output_tokens;
    if (
      maxOutputTokens !== undefined &&
      (typeof maxOutputTokens !== "number" ||
        !Number.isSafeInteger(maxOutputTokens) ||
        maxOutputTokens < 1)
    )
      throw new Error("Invalid AI output token limit");
    const env = entry.credential_env;
    if (
      env !== undefined &&
      (typeof env !== "string" || !/^[A-Z_][A-Z0-9_]*$/.test(env))
    )
      throw new Error("Invalid credential environment reference");
    return [
      key,
      {
        endpoint: url.href,
        local,
        streaming: entry.streaming === true,
        credentialEnv: env,
        structuredModels: structuredModels.map(modelIdentifier),
        temperature,
        maxOutputTokens,
      },
    ] as const;
  });
  const id = project.provider ?? global.provider;
  const value = project.model ?? global.model;
  const model = value === undefined ? undefined : modelIdentifier(value);
  const provider =
    id === undefined ? undefined : new Map(entries).get(identifier(id));
  if (id !== undefined && !provider) throw new Error("Unknown global provider");
  return {
    id,
    policies,
    provider,
    model,
    enabled:
      !!provider &&
      !policies.includes("disabled") &&
      (!policies.includes("local-only") || provider.local) &&
      (!policies.includes("trusted") || trusted.includes(id)),
    requiresApproval: policies.includes("ask"),
  };
}

function modelIdentifier(value: unknown): string {
  if (typeof value !== "string" || !/^[\x21-\x7e]{1,128}$/.test(value))
    throw new Error("Invalid model ID");
  return value;
}
