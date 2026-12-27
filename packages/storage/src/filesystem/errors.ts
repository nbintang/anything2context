export class ContextStoreError extends Error {
  constructor(
    readonly status: 400 | 404 | 412 | 413 | 422 | 429,
    message: string,
  ) {
    super(message);
  }
}
