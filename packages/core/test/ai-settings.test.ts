import { describe, expect, it } from "vitest";
import { resolveAiSettings } from "../src/index.js";

const settings = {
  ai: {
    policy: "ask",
    provider: "main",
    providers: {
      main: {
        endpoint: "https://example.test/v1",
        credential_env: "MODEL_KEY",
      },
    },
  },
};

describe("AI configuration boundaries", () => {
  it("defaults to disabled and intersects project policies", () => {
    expect(resolveAiSettings({}, {}).enabled).toBe(false);
    expect(resolveAiSettings(settings, {}).requiresApproval).toBe(true);
    expect(
      resolveAiSettings(settings, { ai: { policy: "local-only" } }).enabled,
    ).toBe(false);
    expect(
      resolveAiSettings(settings, { ai: { policy: "trusted" } }).enabled,
    ).toBe(false);
  });
  it("rejects project credential destinations and trust grants", () => {
    for (const key of ["providers", "trusted", "endpoint", "credential_env"]) {
      expect(() =>
        resolveAiSettings(settings, { ai: { [key]: "override" } }),
      ).toThrow();
    }
  });
  it("only accepts HTTP on numeric loopback", () => {
    for (const endpoint of [
      "http://example.test",
      "https://u:p@example.test",
      "https://example.test/?key=x",
    ]) {
      expect(() =>
        resolveAiSettings({ ai: { providers: { main: { endpoint } } } }, {}),
      ).toThrow();
    }
    expect(
      resolveAiSettings(
        {
          ai: {
            ...settings.ai,
            policy: "local-only",
            providers: { main: { endpoint: "http://127.0.0.1:1234/v1" } },
          },
        },
        {},
      ).enabled,
    ).toBe(true);
  });
});

it("accepts provider-specific model IDs and pins HTTP localhost to loopback", () => {
  const local = resolveAiSettings(
    {
      ai: {
        policy: "local-only",
        provider: "router",
        model: "cx/custom-model[1m]",
        providers: { router: { endpoint: "http://localhost:20128/v1" } },
      },
    },
    {},
  );
  expect(local.enabled).toBe(true);
  expect(local.model).toBe("cx/custom-model[1m]");
  expect(local.provider?.endpoint).toBe("http://127.0.0.1:20128/v1");
});

it("validates optional global generation settings and keeps existing defaults", () => {
  const existing = resolveAiSettings(settings, {}).provider;
  expect(existing).toMatchObject({ structuredModels: [], streaming: false });
  expect(existing?.maxOutputTokens).toBeUndefined();
  const base = settings.ai.providers.main;
  const provider = (overrides: object) =>
    resolveAiSettings(
      {
        ai: {
          ...settings.ai,
          providers: { main: { ...base, ...overrides } },
        },
      },
      {},
    ).provider;
  expect(
    provider({
      structured_models: ["vendor/model"],
      temperature: 0,
      max_output_tokens: 128,
    }),
  ).toMatchObject({
    structuredModels: ["vendor/model"],
    temperature: 0,
    maxOutputTokens: 128,
  });
  for (const bad of [
    { structured_models: "model" },
    { structured_models: ["invalid model"] },
    { temperature: 3 },
    { max_output_tokens: 0 },
  ])
    expect(() => provider(bad)).toThrow();
});
