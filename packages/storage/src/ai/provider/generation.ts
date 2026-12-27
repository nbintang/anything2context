import {
  type AIProvider,
  type AIRequest,
  type AIResult,
  type ProviderConfig,
} from "@/ai/provider/contracts";
import { providerError, providerFetch } from "@/ai/provider/transport";
import { ContextStoreError } from "@/filesystem/errors";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  enhancementOutput,
  type EnhancementOutput,
} from "@anything2context/core";
import { generateText, type LanguageModelUsage, Output, streamText } from "ai";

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

export async function generateWithProvider(
  id: string,
  name: string,
  endpoint: string,
  config: ProviderConfig,
  apiKey: () => string | undefined,
  getCapabilities: AIProvider["getCapabilities"],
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
