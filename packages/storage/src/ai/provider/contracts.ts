import {
  type EnhancementOutput,
  type resolveAiSettings,
} from "@anything2context/core";

type Provider = NonNullable<ReturnType<typeof resolveAiSettings>["provider"]>;

export type ProviderConfig = Pick<
  Provider,
  "endpoint" | "local" | "streaming"
> &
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
