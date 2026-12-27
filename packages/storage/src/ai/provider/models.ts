import {
  httpError,
  providerError,
  providerFetch,
} from "@/ai/provider/transport";
import { ContextStoreError } from "@/filesystem/errors";

export async function listProviderModels(
  endpoint: string,
  apiKey: () => string | undefined,
  signal: AbortSignal,
) {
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
