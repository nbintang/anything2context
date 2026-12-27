import {
  backupOptionsSchema,
  restoreOptionsSchema,
} from "@anything2context/core";
import {
  applyRestore,
  backupName,
  collectBackup,
  inspectBackup,
  maxBackupUploadBytes,
  previewRestore,
} from "@anything2context/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";

export function backupRoutes(home: string, version: string) {
  const api = new Hono();
  const limit = bodyLimit({ maxSize: maxBackupUploadBytes + 256 * 1024 });

  api.post("/backup", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "JSON backup options required." }, 415);
    const options = backupOptionsSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!options.success)
      return c.json({ error: "Invalid backup options." }, 400);
    const { manifest, canDownload, archive, token } = await collectBackup(
      home,
      options.data,
      version,
    );
    if (c.req.query("download") !== "1")
      return c.json({ manifest, canDownload, token });
    if (c.req.header("if-match") !== token)
      return c.json(
        { error: "Backup contents changed. Review the backup again." },
        412,
      );
    return c.body(Buffer.from(archive()), 200, {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="' + backupName + '"',
    });
  });

  api.post("/restore/inspect", limit, async (c) => {
    if (c.req.header("content-type") !== "application/zip")
      return c.json({ error: "ZIP archive required." }, 415);
    const { manifest, legacy } = inspectBackup(
      new Uint8Array(await c.req.arrayBuffer()),
    );
    return c.json({ manifest, legacy });
  });

  async function restore(c: Context) {
    if (!c.req.header("content-type")?.startsWith("multipart/form-data;"))
      return c.json({ error: "Archive and restore options required." }, 415);
    const body = await c.req.raw.formData().catch(() => undefined);
    const file = body?.get("archive");
    const value = body?.get("options");
    if (
      !(file instanceof File) ||
      typeof value !== "string" ||
      value.length > 256 * 1024
    )
      return c.json(
        { error: "ZIP archive and restore options required." },
        400,
      );
    if (file.size > maxBackupUploadBytes)
      return c.json({ error: "ZIP archive exceeds 72 MiB." }, 413);
    let input: unknown;
    try {
      input = JSON.parse(value);
    } catch {
      return c.json({ error: "Invalid restore options." }, 400);
    }
    const options = restoreOptionsSchema.safeParse(input);
    if (!options.success)
      return c.json({ error: "Invalid restore options." }, 400);
    const archive = new Uint8Array(await file.arrayBuffer());
    if (c.req.method === "POST")
      return c.json(await previewRestore(home, archive, options.data));
    const token = c.req.header("if-match");
    if (!token)
      return c.json({ error: "A reviewed restore token is required." }, 428);
    return c.json(await applyRestore(home, archive, options.data, token));
  }

  api.post("/restore", limit, restore);
  api.put("/restore", limit, restore);
  return api;
}
