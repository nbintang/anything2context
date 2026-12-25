export interface ContextSource {
  body: string;
  revision: string;
  metadata?: { scope: string; visibility: string; updated_at: string };
}

export class ContextRequestError extends Error {
  readonly status: number;
  readonly retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.status = status;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

export async function contextRequest<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    if (response.status === 401 && !url.startsWith("/api/auth/"))
      window.dispatchEvent(new Event("anything2context:auth-required"));
    const data: { error?: string } | null = await response
      .json()
      .catch(() => null);
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw new ContextRequestError(
      data?.error ?? `Permintaan gagal (HTTP ${response.status}).`,
      response.status,
      response.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter > 0
        ? retryAfter
        : undefined,
    );
  }
  return response.json() as Promise<T>;
}
