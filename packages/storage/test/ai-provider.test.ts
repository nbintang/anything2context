import { afterEach, it, expect, vi } from "vitest";
import {
  createAIProvider,
  discoverModels,
  generateProposal,
} from "../src/index.js";

const config = {
  endpoint: "https://fixture.invalid/custom/v1",
  local: false,
  streaming: false,
  credentialEnv: "CONTEXTANT_FIXTURE_KEY",
};
const payload = {
  model: "vendor/fixture",
  messages: [{ role: "user" as const, content: "Passive input" }],
};
const output = {
  edits: ["Keep Node.js 26 and run `pnpm test`."],
  summary: "Clarified wording.",
  recommendations: ["Consider documenting who owns releases."],
  warnings: [],
  conflicts: [],
};
const signal = () => new AbortController().signal;
const completion = (content: string, finish_reason = "stop") =>
  Response.json({
    choices: [{ message: { content }, finish_reason }],
    usage: { prompt_tokens: 12, completion_tokens: 20 },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("uses only the configured destination and preserves environment credentials and call settings", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "fixture-value");
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() =>
      Response.json({ data: [{ id: payload.model }] }),
    )
    .mockImplementationOnce(() => completion("proposal"));
  vi.stubGlobal("fetch", fetcher);
  const provider = createAIProvider("custom", {
    ...config,
    temperature: 0.25,
    maxOutputTokens: 200,
  });
  expect(provider.id).toBe("custom");
  expect(provider.name).toBe("custom");
  expect(provider.getCapabilities(payload.model)).toEqual({
    structuredOutput: false,
    streaming: false,
  });
  await provider.testConnection(signal());
  expect(await provider.generate(payload, signal())).toMatchObject({
    text: "proposal",
    provider: "custom",
    model: payload.model,
    usage: { input: 12, output: 20 },
  });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    config.endpoint + "/models",
    config.endpoint + "/chat/completions",
  ]);
  const [, options] = fetcher.mock.calls[1]!;
  expect(options.redirect).toBe("error");
  expect(new Headers(options.headers).get("authorization")).toBe(
    "Bearer fixture-value",
  );
  expect(JSON.parse(options.body)).toMatchObject({
    ...payload,
    temperature: 0.25,
    max_tokens: 200,
  });
});

it("uses project credentials and keeps local endpoints keyless when no credentials are configured", async () => {
  const local = {
    endpoint: "http://127.0.0.1:20128/v1",
    local: true,
    streaming: false,
  };
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() =>
      Response.json({ data: [{ id: payload.model }] }),
    )
    .mockImplementation(() => completion("proposal"));
  vi.stubGlobal("fetch", fetcher);
  expect(await discoverModels(local, signal())).toEqual([payload.model]);
  await generateProposal(local, payload, signal());
  await generateProposal(local, payload, signal(), "project-key");
  const headers = fetcher.mock.calls.map(
    ([, options]) => new Headers(options.headers),
  );
  expect(headers[0]?.has("x-9router-token-saver")).toBe(false);
  expect(headers[1]?.get("x-9router-token-saver")).toBe("off");
  expect(headers[1]?.has("authorization")).toBe(false);
  expect(headers[2]?.get("authorization")).toBe("Bearer project-key");
});

it("uses SDK schema output only for opted-in models and strictly parses the JSON text fallback", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(() => completion(JSON.stringify(output)));
  vi.stubGlobal("fetch", fetcher);
  const provider = createAIProvider(
    "fixture",
    { ...config, structuredModels: [payload.model] },
    "fixture-key",
  );
  expect(provider.getCapabilities(payload.model).structuredOutput).toBe(true);
  expect(
    (
      await provider.generate(
        { ...payload, responseFormat: "json-schema" },
        signal(),
      )
    ).output,
  ).toEqual(output);
  const fallback = {
    ...payload,
    model: "local",
    responseFormat: "json-text" as const,
  };
  expect((await provider.generate(fallback, signal())).output).toEqual(output);
  expect(JSON.parse(fetcher.mock.calls[0]?.[1].body).response_format.type).toBe(
    "json_schema",
  );
  expect(JSON.parse(fetcher.mock.calls[1]?.[1].body)).not.toHaveProperty(
    "response_format",
  );
  fetcher.mockImplementation(() =>
    completion(JSON.stringify({ ...output, addedFact: "unverified" })),
  );
  await expect(provider.generate(fallback, signal())).rejects.toThrow(
    "Invalid proposal",
  );
  await expect(
    provider.generate({ ...payload, responseFormat: "json-schema" }, signal()),
  ).rejects.toThrow("Invalid provider response");
  fetcher.mockImplementation(
    () =>
      new Response("unsupported schema; private diagnostic", { status: 400 }),
  );
  await expect(
    provider.generate({ ...payload, responseFormat: "json-schema" }, signal()),
  ).rejects.toThrow("remove it from structured_models");
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it.each([
  [401, "private provider diagnostic", "Invalid provider credentials"],
  [404, "private provider diagnostic", "Provider request failed (HTTP 404)"],
  [429, "private provider diagnostic", "Retry after 3 seconds"],
  [200, "{}", "Invalid provider response"],
  [200, "invalid-json", "Invalid provider response"],
  [200, "a".repeat(512 * 1024 + 1), "too large"],
])(
  "sanitizes HTTP %s and does not retry generation",
  async (status, body, message) => {
    const fetcher = vi.fn(
      () => new Response(body, { status, headers: { "retry-after": "3" } }),
    );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      generateProposal(config, payload, signal(), "fixture-key"),
    ).rejects.toThrow(message);
    expect(fetcher).toHaveBeenCalledOnce();
  },
);

it("rejects truncated or credential-echoing output", async () => {
  const provider = createAIProvider("fixture", config, "fixture-key");
  vi.stubGlobal("fetch", () => completion("partial", "length"));
  await expect(provider.generate(payload, signal())).rejects.toThrow(
    "output token limit",
  );
  vi.stubGlobal("fetch", () => completion("Echo fixture-key"));
  await expect(provider.generate(payload, signal())).rejects.toThrow(
    "Secret detected in proposal",
  );
});

it("reports a context-window error without exposing the provider diagnostic", async () => {
  const provider = createAIProvider("fixture", config, "fixture-key");
  vi.stubGlobal("fetch", () =>
    Response.json(
      {
        error: {
          message: "Contains private source text",
          code: "context_length_exceeded",
        },
      },
      { status: 400 },
    ),
  );
  await expect(provider.generate(payload, signal())).rejects.toThrow(
    "Provider context window exceeded. Try a shorter selection or a model with a larger context window.",
  );
});

it("does not send without required credentials", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(generateProposal(config, payload, signal())).rejects.toThrow(
    "Set CONTEXTANT_FIXTURE_KEY",
  );
  expect(fetcher).not.toHaveBeenCalled();
});

const sse = (value: unknown) => "data: " + JSON.stringify(value) + "\n\n";
const chunk = (delta: object, finish_reason?: string) =>
  sse({ choices: [{ index: 0, delta, finish_reason }] });
const eventStream = (body: BodyInit) =>
  new Response(body, { headers: { "content-type": "text/event-stream" } });

it("streams SDK deltas, validates the completed result and rejects interrupted output", async () => {
  const provider = createAIProvider(
    "fixture",
    { ...config, streaming: true },
    "fixture-key",
  );
  const text = JSON.stringify(output);
  const part = chunk({ content: text });
  const onText = vi.fn();
  vi.stubGlobal("fetch", () =>
    eventStream(part + chunk({}, "stop") + "data: [DONE]\n\n"),
  );
  expect(
    (
      await provider.stream(
        { ...payload, responseFormat: "json-text" },
        signal(),
        onText,
      )
    ).output,
  ).toEqual(output);
  expect(onText).toHaveBeenCalledWith(text);
  vi.stubGlobal("fetch", () => eventStream(part));
  await expect(provider.stream(payload, signal())).rejects.toThrow(
    "Invalid provider response",
  );
});

it("cancels a stream and makes no request for an already expired deadline", async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const fetcher = vi.fn((_url, init: RequestInit) =>
    eventStream(
      new ReadableStream({
        start(stream) {
          stream.enqueue(
            new TextEncoder().encode(chunk({ content: "partial" })),
          );
          init.signal?.addEventListener("abort", () =>
            stream.error(init.signal?.reason),
          );
          started.resolve();
        },
      }),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  const provider = createAIProvider("fixture", config, "fixture-key");
  const pending = provider.stream(payload, controller.signal);
  const rejected = expect(pending).rejects.toThrow("interrupted");
  await started.promise;
  controller.abort();
  await rejected;
  await expect(
    provider.generate(
      payload,
      AbortSignal.abort(new DOMException("deadline", "TimeoutError")),
    ),
  ).rejects.toThrow("timed out");
  expect(fetcher).toHaveBeenCalledOnce();
});
