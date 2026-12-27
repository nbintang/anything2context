import { cancel, isCancel, password } from "@clack/prompts";

export class PromptCancelled extends Error {}

export async function readDashboardSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stderr.isTTY || process.env.CI)
    throw new Error("Password input requires an interactive terminal.");

  const output = process.stderr;
  const result = await password({ message: prompt.trimEnd(), output });
  if (isCancel(result)) {
    cancel("Password input cancelled.", { output });
    throw new PromptCancelled();
  }
  return result;
}
