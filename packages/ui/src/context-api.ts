export interface ContextSource {
  body: string;
  revision: string;
  metadata?: { scope: string; visibility: string; updated_at: string };
}

export class ContextRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function contextRequest<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    if (response.status === 401 && !url.startsWith("/api/auth/"))
      window.dispatchEvent(new Event("contextant:auth-required"));
    const data: { error?: string } | null = await response
      .json()
      .catch(() => null);
    throw new ContextRequestError(
      data?.error ?? `Permintaan gagal (HTTP ${response.status}).`,
      response.status,
    );
  }
  return response.json() as Promise<T>;
}
