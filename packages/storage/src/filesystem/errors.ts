export class ContextStoreError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 412 | 413 | 415 | 422 | 429,
    message: string,
  ) {
    super(message);
  }
}
