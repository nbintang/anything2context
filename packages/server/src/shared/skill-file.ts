import {
  ContextStoreError,
  legacyPreview,
  type SkillFileRequest,
  type SkillFileResult,
} from "@anything2context/storage";
import type { Context } from "hono";

export function skillFileRequest(c: Context): SkillFileRequest {
  const { file = "SKILL.md", mode, revision } = c.req.query();
  if (mode !== undefined && mode !== "image" && mode !== "download")
    throw new ContextStoreError(400, "Invalid file preview mode.");
  if (revision !== undefined && !/^[0-9a-f]{64}$/.test(revision))
    throw new ContextStoreError(400, "Invalid file revision.");
  return { file, mode, revision };
}

export function skillFileResponse(
  c: Context,
  result: SkillFileResult,
  legacy = false,
) {
  if (!result.body)
    return c.json(
      legacy && c.req.query("view") !== "resource"
        ? legacyPreview(result)
        : result.data,
    );
  const { bytes, mimeType, name } = result.body;
  c.header("Content-Type", mimeType);
  c.header("Content-Length", String(bytes.length));
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  if (mimeType === "application/octet-stream") {
    const filename = encodeURIComponent(name).replace(
      /[!'()*]/g,
      (char) => "%" + char.charCodeAt(0).toString(16),
    );
    c.header("Content-Disposition", `attachment; filename*=UTF-8''${filename}`);
  }
  let offset = 0;
  return c.body(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        const end = Math.min(offset + 64 * 1024, bytes.length);
        if (end > offset) controller.enqueue(bytes.subarray(offset, end));
        offset = end;
        if (offset === bytes.length) controller.close();
      },
    }),
  );
}
