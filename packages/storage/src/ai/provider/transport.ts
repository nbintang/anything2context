import { ContextStoreError } from "@/filesystem/errors";
import { APICallError } from "ai";

const responseLimit = 512 * 1024;

export const providerFetch: typeof fetch = async (input, init) => {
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

export function httpError(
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

export function providerError(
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
