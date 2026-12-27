import { createSettingsStore } from "@anything2context/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ProjectRequest } from "@/shared/project-request";
export function registerSettings(
  app: Hono,
  { selection }: ProjectRequest,
  settings: ReturnType<typeof createSettingsStore>,
) {
  app.get("/api/settings", async (c) => {
    return c.json(
      await settings.getRaw(
        await selection(c),
        c.req.query("section") === "ai",
      ),
    );
  });
  app.put("/api/settings", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const project = await selection(c);
    const data: unknown = await c.req.json().catch(() => null);
    if (
      !data ||
      typeof data !== "object" ||
      !("source" in data) ||
      typeof data.source !== "string" ||
      !("before" in data) ||
      typeof data.before !== "string"
    )
      return c.json({ error: "Source and previous revision required" }, 400);
    await settings.putRaw(
      project,
      c.req.query("section") === "ai",
      data.source,
      data.before,
    );
    return c.json({ source: data.source });
  });
  function settingsSection(c: Context) {
    return c.req.query("section") === "ai" ? "ai" : "general";
  }
  app.get("/api/settings/form", async (c) => {
    return c.json(
      await settings.getForm(await selection(c), settingsSection(c)),
    );
  });
  app.post(
    "/api/settings/form",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      const input: unknown = await c.req.json().catch(() => null);
      return c.json(
        await settings.review(await selection(c), settingsSection(c), input),
      );
    },
  );
  app.put(
    "/api/settings/form",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      const input: unknown = await c.req.json().catch(() => null);
      await settings.apply(
        await selection(c),
        settingsSection(c),
        input,
        c.req.header("If-Match"),
      );
      return c.json({ saved: true });
    },
  );
}
