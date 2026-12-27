import { ReadError } from "@/project-data";

const responseLimit = 2 * 1024 * 1024;

export function encode(value: unknown) {
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > responseLimit)
    throw new ReadError("response_too_large", "Response exceeds 2 MiB.");
  return text;
}

export function report(error: unknown, operation: string) {
  if (error instanceof ReadError) return error;
  const category =
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z_]+$/.test(error.code)
      ? error.code
      : "unexpected error";
  process.stderr.write(`Anything2Context MCP ${operation}: ${category}\n`);
  return new ReadError(
    "storage_error",
    "Could not read Anything2Context data.",
  );
}
