import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  generateText,
  Output,
  streamText,
  type LanguageModelUsage,
} from "ai";
import {
  enhancementOutput,
  type EnhancementOutput,
  type resolveAiSettings,
} from "@anything2context/core";
import { ContextStoreError } from "./context-store.js";

type Provider = NonNullable<ReturnType<typeof resolveAiSettings>["provider"]>;
type ProviderConfig = Pick<Provider, "endpoint" | "local" | "streaming"> &
  Partial<Provider>;

export interface AIRequest {
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  responseFormat?: "json-schema" | "json-text";
  temperature?: number;
  maxOutputTokens?: number;
}

export interface AIResult {
  text: string;
  output?: EnhancementOutput;
  usage?: { input: number; output: number };
  provider: string;
  model: string;
}

export interface AIProvider {
  id: string;
  name: string;
  testConnection(signal: AbortSignal): Promise<void>;
  listModels(signal: AbortSignal): Promise<string[]>;
  generate(request: AIRequest, signal: AbortSignal): Promise<AIResult>;
  stream(
    request: AIRequest,
    signal: AbortSignal,
    onText?: (delta: string) => void,
  ): Promise<AIResult>;
  getCapabilities(model: string): {
    structuredOutput: boolean;
    streaming: boolean;
  };
}

const responseLimit = 512 * 1024;

const providerFetch: typeof fetch = async (input, init) => {
  let response: Response;
  try {
    response = await fetch(input, { ...init, redirect: "error" });
  } catch {
    throw new ContextStoreError(422, "Provider transport failed.");
  }
  if (!response.body) return response;
  let bytes = 0;
  // Bound wire data before the SDK parses it, including error bodies and SSE metadata.
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > responseLimit)
          throw new ContextStoreError(422, "Provider response too large.");
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
};

function httpError(
  status: number | undefined,
  retryAfter?: string | null,
  structured?: boolean,
) {
  if (status === 429) {
    const wait =
      retryAfter && /^\d{1,8}$/.test(retryAfter)
        ? ` Retry after ${retryAfter} seconds.`
        : "";
    return new ContextStoreError(422, "Provider rate limit." + wait);
  }
  if (status === 401 || status === 403)
    return new ContextStoreError(422, "Invalid provider credentials.");
  if (status === 413 || (status === 422 && !structured))
    return new ContextStoreError(
      422,
      "Provider rejected the request size or model. Try a shorter selection or check the model ID.",
    );
  if (structured && (status === 400 || status === 422))
    return new ContextStoreError(
      422,
      "Provider rejected the structured request. Check model support and remove it from structured_models if necessary.",
    );
  if (status === 404)
    return new ContextStoreError(
      422,
      "Provider request failed (HTTP 404). Check the endpoint and model ID.",
    );
  return new ContextStoreError(
    422,
    `Provider request failed (HTTP ${status}).`,
  );
}

function providerError(
  error: unknown,
  signal: AbortSignal,
  structured = false,
) {
  if (signal.aborted)
    return new ContextStoreError(
      422,
      signal.reason?.name === "TimeoutError"
        ? "Provider request timed out."
        : "Provider request interrupted.",
    );
  for (
    let cause = error, depth = 0;
    cause instanceof Error && depth < 8;
    cause = cause.cause, depth++
  ) {
    if (cause instanceof ContextStoreError) return cause;
  }
  if (
    APICallError.isInstance(error) &&
    error.statusCode &&
    error.statusCode >= 400
  ) {
    const data = error.data as { error?: { code?: unknown } } | undefined;
    if (data?.error?.code === "context_length_exceeded")
      return new ContextStoreError(
        422,
        "Provider context window exceeded. Try a shorter selection or a model with a larger context window.",
      );
    return httpError(
      error.statusCode,
      error.responseHeaders?.["retry-after"],
      structured,
    );
  }
  return new ContextStoreError(
    422,
    "Invalid provider response. Check the selected model and its response format.",
  );
}

function usageFrom({
  inputTokens,
  outputTokens,
}: LanguageModelUsage): AIResult["usage"] {
  return inputTokens !== undefined &&
    Number.isSafeInteger(inputTokens) &&
    inputTokens >= 0 &&
    outputTokens !== undefined &&
    Number.isSafeInteger(outputTokens) &&
    outputTokens >= 0
    ? { input: inputTokens, output: outputTokens }
    : undefined;
}

export function createAIProvider(
  id: string,
  config: ProviderConfig,
  projectKey?: string,
): AIProvider {
  const endpoint = config.endpoint.replace(/\/$/, "");
  const url = new URL(endpoint);
  if (
    url.hostname === "generativelanguage.googleapis.com" &&
    url.pathname === "/v1beta/interactions"
  )
    throw new ContextStoreError(
      422,
      "Gemini Interactions cannot be used as an OpenAI-compatible base URL. Use https://generativelanguage.googleapis.com/v1beta/openai/.",
    );
  const name = id;
  function apiKey() {
    const key =
      projectKey ?? (config.credentialEnv && process.env[config.credentialEnv]);
    if (config.credentialEnv && !key)
      throw new ContextStoreError(
        422,
        `Missing provider credentials. Add an API key in Global or Project Settings under AI Providers. Set ${config.credentialEnv} if you use environment credentials.`,
      );
    return key;
  }

  const getCapabilities = (model: string) => ({
    structuredOutput: config.structuredModels?.includes(model) ?? false,
    streaming: config.streaming,
  });

  async function listModels(signal: AbortSignal) {
    try {
      signal.throwIfAborted();
      const key = apiKey();
      const response = await providerFetch(endpoint + "/models", {
        signal,
        headers: key ? { authorization: "Bearer " + key } : {},
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw httpError(response.status, response.headers.get("retry-after"));
      }
      const result = await response.json();
      if (
        !Array.isArray(result?.data) ||
        !result.data.every(
          (item: { id?: unknown } | null) =>
            typeof item?.id === "string" && item.id.length <= 128,
        )
      )
        throw new ContextStoreError(422, "Invalid model list.");
      return result.data.map((item: { id: string }) => item.id);
    } catch (error) {
      throw providerError(error, signal);
    }
  }

  async function run(
    request: AIRequest,
    abortSignal: AbortSignal,
    streaming: boolean,
    onText?: (delta: string) => void,
  ): Promise<AIResult> {
    const structured = request.responseFormat === "json-schema";
    try {
      abortSignal.throwIfAborted();
      if (structured && !getCapabilities(request.model).structuredOutput)
        throw new ContextStoreError(
          422,
          "Native structured output is unavailable for this model.",
        );
      const key = apiKey();
      const adapter = createOpenAICompatible({
        name,
        baseURL: endpoint,
        apiKey: key,
        headers: config.local ? { "x-9router-token-saver": "off" } : undefined,
        supportsStructuredOutputs: structured,
        fetch: providerFetch,
      });
      const options = {
        model: adapter.chatModel(request.model),
        messages: request.messages,
        allowSystemInMessages: true,
        temperature: request.temperature ?? config.temperature,
        maxOutputTokens: request.maxOutputTokens ?? config.maxOutputTokens,
        abortSignal,
        maxRetries: 0,
        onWarning: () => {},
        output: structured
          ? Output.object({ schema: enhancementOutput })
          : undefined,
      };
      const result = streaming
        ? streamText({ ...options, streamRetries: 0, onError: () => {} })
        : await generateText(options);
      if ("fullStream" in result) {
        for await (const part of result.fullStream) {
          if (part.type === "error") throw part.error;
          if (part.type === "text-delta") onText?.(part.text);
        }
      }
      abortSignal.throwIfAborted();
      const finish = await result.finishReason;
      if (finish === "length")
        throw new ContextStoreError(
          422,
          "Provider reached its output token limit. Try a shorter selection or increase the output token limit.",
        );
      if (finish !== "stop" || (await result.toolCalls).length)
        throw new ContextStoreError(
          422,
          "Invalid provider response: generation did not finish normally.",
        );
      const text = await result.text;
      if (!text.trim()) throw new ContextStoreError(422, "Invalid proposal.");
      let output: EnhancementOutput | undefined;
      if (structured) output = await result.output;
      else if (request.responseFormat === "json-text") {
        const parsed = enhancementOutput.safeParse(JSON.parse(text));
        if (!parsed.success)
          throw new ContextStoreError(
            422,
            "Invalid proposal: the model returned an unexpected JSON structure.",
          );
        output = parsed.data;
      }
      if (
        key &&
        (text.includes(key) ||
          (output &&
            [
              output.summary,
              ...output.edits,
              ...output.recommendations,
              ...output.warnings,
              ...output.conflicts,
            ].some((value) => value.includes(key))))
      )
        throw new ContextStoreError(422, "Secret detected in proposal.");
      return {
        text,
        output,
        usage: usageFrom(await result.totalUsage),
        provider: id,
        model: request.model,
      };
    } catch (error) {
      throw providerError(error, abortSignal, structured);
    }
  }

  return {
    id,
    name,
    listModels,
    async testConnection(signal) {
      await listModels(signal);
    },
    generate: (request, signal) => run(request, signal, false),
    stream: (request, signal, onText) => run(request, signal, true, onText),
    getCapabilities,
  };
}

export function discoverModels(
  provider: ProviderConfig,
  signal: AbortSignal,
  projectKey?: string,
) {
  return createAIProvider("openai-compatible", provider, projectKey).listModels(
    signal,
  );
}

export async function generateProposal(
  provider: ProviderConfig,
  payload: {
    model: string;
    stream?: boolean;
    messages: { role: string; content: string }[];
  },
  signal: AbortSignal,
  projectKey?: string,
) {
  const messages = payload.messages.map<AIRequest["messages"][number]>(
    ({ role, content }) => {
      if (role !== "system" && role !== "user" && role !== "assistant")
        throw new ContextStoreError(422, "Invalid provider message role.");
      return { role, content };
    },
  );
  const adapter = createAIProvider("openai-compatible", provider, projectKey);
  const { text, usage } = await (
    payload.stream ? adapter.stream : adapter.generate
  )({ ...payload, messages }, signal);
  return { text, usage };
}
