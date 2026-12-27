import {
  type AIProvider,
  type AIRequest,
  type ProviderConfig,
} from "@/ai/provider/contracts";
import { generateWithProvider } from "@/ai/provider/generation";
import { listProviderModels } from "@/ai/provider/models";
import { ContextStoreError } from "@/filesystem/errors";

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

  const listModels = (signal: AbortSignal) =>
    listProviderModels(endpoint, apiKey, signal);
  const run = (
    request: AIRequest,
    signal: AbortSignal,
    streaming: boolean,
    onText?: (delta: string) => void,
  ) =>
    generateWithProvider(
      id,
      name,
      endpoint,
      config,
      apiKey,
      getCapabilities,
      request,
      signal,
      streaming,
      onText,
    );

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
