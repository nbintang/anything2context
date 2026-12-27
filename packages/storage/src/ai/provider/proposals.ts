import { type AIRequest, type ProviderConfig } from "@/ai/provider/contracts";
import { createAIProvider } from "@/ai/provider/factory";
import { ContextStoreError } from "@/filesystem/errors";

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
