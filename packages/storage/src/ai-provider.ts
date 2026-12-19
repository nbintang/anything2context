import type { resolveAiSettings } from "@contextant/core";
import { ContextStoreError } from "./context-store.js";

type Provider = NonNullable<ReturnType<typeof resolveAiSettings>["provider"]>;

async function request(
  provider: Provider,
  route: string,
  signal: AbortSignal,
  payload?: unknown,
  projectKey?: string,
) {
  const key =
    projectKey ??
    (provider.credentialEnv && process.env[provider.credentialEnv]);
  if (provider.credentialEnv && !key)
    throw new ContextStoreError(
      422,
      `Missing provider credentials. Add an API key in project Settings → AI Providers. Set ${provider.credentialEnv} only if you use environment credentials.`,
    );
  const response = await fetch(provider.endpoint.replace(/\/$/, "") + route, {
    signal,
    redirect: "error",
    method: payload ? "POST" : "GET",
    headers: {
      ...(key ? { authorization: "Bearer " + key } : {}),
      ...(payload ? { "content-type": "application/json" } : {}),
      // Keep local 9Router prompt transformations out of the approved request.
      ...(provider.local && route === "/chat/completions"
        ? { "x-9router-token-saver": "off" }
        : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  }).catch(() => {
    throw new ContextStoreError(
      422,
      signal.aborted
        ? "Provider request interrupted."
        : "Provider transport failed.",
    );
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    const wait = response.headers.get("retry-after");
    const retry =
      wait && /^\d{1,8}$/.test(wait)
        ? " Retry after " + wait + " seconds."
        : "";
    throw new ContextStoreError(
      422,
      response.status === 429
        ? "Provider rate limit." + retry
        : [401, 403].includes(response.status)
          ? "Invalid provider credentials."
          : `Provider request failed (HTTP ${response.status}).`,
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 512 * 1024) {
      await reader.cancel();
      throw new ContextStoreError(422, "Provider response too large.");
    }
    chunks.push(value);
  }
  try {
    const source = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks),
    );
    if (
      response.headers.get("content-type")?.split(";")[0] ===
      "text/event-stream"
    ) {
      let text = "",
        done = false;
      for (const event of source.replace(/\r\n?/g, "\n").split("\n\n")) {
        const data = event
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (!data) continue;
        if (data === "[DONE]") {
          done = true;
          break;
        }
        const delta = JSON.parse(data)?.choices?.[0]?.delta;
        if (
          !delta ||
          (delta.content != null && typeof delta.content !== "string") ||
          delta.tool_calls ||
          delta.function_call
        )
          throw new Error();
        text += delta.content ?? "";
      }
      if (!done) throw new Error();
      return { choices: [{ message: { content: text } }] };
    }
    return JSON.parse(source);
  } catch {
    throw new ContextStoreError(422, "Invalid provider response.");
  }
}

export async function discoverModels(
  provider: Provider,
  signal: AbortSignal,
  projectKey?: string,
): Promise<string[]> {
  const result = await request(
    provider,
    "/models",
    signal,
    undefined,
    projectKey,
  ).catch((error) => {
    if (
      !signal.aborted &&
      error instanceof ContextStoreError &&
      error.message === "Provider transport failed."
    )
      return request(provider, "/models", signal, undefined, projectKey);
    throw error;
  });
  if (
    !Array.isArray(result?.data) ||
    !result.data.every(
      (item: { id?: unknown } | null) =>
        typeof item?.id === "string" && item.id.length <= 128,
    )
  )
    throw new ContextStoreError(422, "Invalid model list.");
  return result.data.map((item: { id: string }) => item.id);
}

export async function generateProposal(
  provider: Provider,
  payload: {
    model: string;
    stream?: boolean;
    messages: { role: string; content: string }[];
  },
  signal: AbortSignal,
  projectKey?: string,
) {
  const result = await request(
    provider,
    "/chat/completions",
    signal,
    payload,
    projectKey,
  );
  const proposal = result?.choices?.[0]?.message?.content;
  if (typeof proposal !== "string" || !proposal.trim())
    throw new ContextStoreError(422, "Invalid proposal.");
  const input = result.usage?.prompt_tokens,
    output = result.usage?.completion_tokens;
  const usage =
    Number.isSafeInteger(input) &&
    input >= 0 &&
    Number.isSafeInteger(output) &&
    output >= 0
      ? { input: Number(input), output: Number(output) }
      : undefined;
  return { text: proposal, usage };
}
