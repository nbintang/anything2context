import type { Hono } from "hono";

export function registerMediaPreview(app: Hono) {
  app.get("/api/media-preview", (c) => {
    const kind = c.req.query("kind");
    const url = URL.parse(c.req.query("url") ?? "");
    if (
      (kind !== "image" && kind !== "audio" && kind !== "video") ||
      !url ||
      url.protocol !== "https:" ||
      url.username ||
      url.password
    ) {
      return c.text("Invalid media URL.", 400);
    }
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; img-src https:; media-src https:; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox; base-uri 'none'; form-action 'none'",
    );
    const src = url.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    const media =
      kind === "image"
        ? `<img src="${src}" alt="Embedded image">`
        : `<${kind} src="${src}" controls preload="metadata"></${kind}>`;
    return c.html(`<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Media preview</title>
<style>
  html, body { margin: 0; height: 100%; }
  body { display: grid; place-items: center; }
  img, video { display: block; width: 100%; height: 100%; object-fit: contain; }
  audio { width: 100%; }
</style>
${media}</html>`);
  });
}
