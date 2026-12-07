import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { renderDiff } from "@contextant/core";
import { ContextStoreError, createContextStore } from "@contextant/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";

export function startUiServer(
  projectRoot: string,
  uiRoot: string,
  port: number,
) {
  const app = createApp(projectRoot, uiRoot);
  return new Promise<number>((resolve, reject) => {
    const server = serve(
      { fetch: app.fetch, hostname: "127.0.0.1", port },
      (info) => {
        server.off("error", reject);
        resolve(info.port);
      },
    );
    server.once("error", reject);
  });
}

function getPath(c: Context): string {
  const path = c.req.query("path");
  if (!path) throw new ContextStoreError(400, "Parameter path diperlukan.");
  return path;
}

function preview(before: string, after: string): string {
  if (before === after) return "";
  // Keep the LCS table bounded on large documents.
  if (before.split("\n").length * after.split("\n").length > 1_000_000) {
    return [renderDiff(before, ""), renderDiff("", after)]
      .filter(Boolean)
      .join("\n");
  }
  return renderDiff(before, after) || "Perubahan akhir baris";
}

export function createApp(projectRoot: string, uiRoot: string) {
  const store = createContextStore(projectRoot);
  const app = new Hono();

  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const host = c.req.header("host");
    if (url.hostname !== "127.0.0.1" || (host && host !== url.host)) {
      return c.text("Host tidak diizinkan.", 403);
    }
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    await next();
  });

  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    if (
      (origin && origin !== new URL(c.req.url).origin) ||
      (site && site !== "same-origin" && site !== "none")
    ) {
      return c.json({ error: "Origin tidak diizinkan." }, 403);
    }
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof ContextStoreError)
      return c.json({ error: error.message }, error.status);
    console.error("Contextant gagal menangani permintaan.", error.name);
    return c.json({ error: "Operasi file gagal." }, 500);
  });

  app.get("/api/contexts", async (c) => c.json({ files: await store.list() }));
  app.get("/api/context", async (c) => {
    const { body, revision } = await store.read(getPath(c));
    c.header("ETag", revision);
    return c.json({ body, revision });
  });

  const limit = bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: "Permintaan terlalu besar." }, 413),
  });
  app.on(["POST", "PUT"], "/api/context", limit, async (c) => {
    if (
      c.req.header("content-type")?.split(";")[0]?.trim() !== "application/json"
    ) {
      return c.json({ error: "Gunakan application/json." }, 415);
    }
    const revision = c.req.header("if-match");
    if (!revision) return c.json({ error: "Header If-Match diperlukan." }, 428);
    const path = getPath(c);
    const data: unknown = await c.req.json().catch(() => null);
    if (
      !data ||
      typeof data !== "object" ||
      !("body" in data) ||
      typeof data.body !== "string"
    ) {
      return c.json({ error: "Isi Markdown harus berupa teks." }, 400);
    }
    if (c.req.method === "POST") {
      const current = await store.readVersion(path, revision);
      return c.json({ diff: preview(current.body, data.body) });
    }
    const savedRevision = await store.write(path, revision, data.body);
    c.header("ETag", savedRevision);
    return c.json({ revision: savedRevision });
  });

  app.get("/", serveStatic({ root: uiRoot, path: "index.html" }));
  app.use("/assets/*", serveStatic({ root: uiRoot }));
  return app;
}
