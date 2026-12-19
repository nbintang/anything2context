import { afterEach, it, expect, vi } from "vitest";
import { discoverModels, generateProposal } from "../src/index.js";
const provider = {
  endpoint: "https://fixture.invalid/v1",
  local: false,
  streaming: false,
  credentialEnv: "CONTEXTANT_FIXTURE_KEY",
};
const payload = {
  model: "fixture",
  messages: [{ role: "user", content: "Passive input" }],
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("uses the configured HTTPS destination, environment credential and refuses redirects", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "fixture-value");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: [{ id: "fixture" }] }))
    .mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: "proposal" } }] }),
    );
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  expect(await discoverModels(provider, signal)).toEqual(["fixture"]);
  expect(await generateProposal(provider, payload, signal)).toMatchObject({
    text: "proposal",
  });
  expect(fetcher).toHaveBeenLastCalledWith(
    "https://fixture.invalid/v1/chat/completions",
    expect.objectContaining({
      redirect: "error",
      headers: expect.objectContaining({
        authorization: "Bearer fixture-value",
      }),
      body: JSON.stringify(payload),
    }),
  );
});
it("opts out of 9Router token savers only for local enhancement requests", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "fixture-value");
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ data: [{ id: "fixture" }] }))
    .mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: '["proposal"]' } }] }),
    );
  vi.stubGlobal("fetch", fetcher);
  const local = {
    ...provider,
    local: true,
    endpoint: "http://127.0.0.1:20128/v1",
  };
  const signal = new AbortController().signal;
  await discoverModels(local, signal);
  await generateProposal(local, payload, signal);
  expect(fetcher.mock.calls[0]?.[1]?.headers).not.toHaveProperty(
    "x-9router-token-saver",
  );
  expect(fetcher.mock.calls[1]?.[1]?.headers).toHaveProperty(
    "x-9router-token-saver",
    "off",
  );
});
it.each([
  [401, "private provider diagnostic", "Invalid provider credentials"],
  [404, "private provider diagnostic", "Provider request failed (HTTP 404)"],
  [429, "private provider diagnostic", "Retry after 3 seconds"],
  [200, "{}", "Invalid proposal"],
  [200, "invalid-json", "Invalid provider response"],
  [200, "a".repeat(512 * 1024 + 1), "too large"],
])(
  "rejects HTTP %s with a sanitized category",
  async (status, body, message) => {
    vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "fixture-value");
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(body as string, {
          status: Number(status),
          headers: { "retry-after": "3" },
        }),
      ),
    );
    await expect(
      generateProposal(provider, payload, new AbortController().signal),
    ).rejects.toThrow(String(message));
  },
);
it("names a missing credential without contacting the provider", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(
    generateProposal(provider, payload, new AbortController().signal),
  ).rejects.toThrow("Set CONTEXTANT_FIXTURE_KEY");
  expect(fetcher).not.toHaveBeenCalled();
});
it("collects bounded streamed text and rejects incomplete streams", async () => {
  vi.stubEnv("CONTEXTANT_FIXTURE_KEY", "fixture-value");
  const part = 'data: {"choices":[{"delta":{"content":"sample"}}]}\n\n';
  for (const done of [true, false]) {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(part + (done ? "data: [DONE]\n\n" : ""), {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );
    const result = generateProposal(
      { ...provider, streaming: true },
      { ...payload, stream: true },
      new AbortController().signal,
    );
    if (done) expect(await result).toMatchObject({ text: "sample" });
    else await expect(result).rejects.toThrow("Invalid provider response");
  }
});
