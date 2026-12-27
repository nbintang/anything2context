import { bodyLimit } from "hono/body-limit";
import {
  ContextStoreError,
  validAiKey,
  aiHistory,
} from "@anything2context/storage";
import { type Hono, type Context } from "hono";
import {
  readProjectSelection,
  type ProjectRequest,
} from "@/shared/project-request";
import type { AiProviderService } from "@/services/ai-provider";
import type { EnhancementService } from "@/services/enhancement";
function target(c: Context) {
  return {
    project: readProjectSelection(c),
    path: c.req.query("path"),
    revision: c.req.header("if-match"),
  };
}
export function registerAi(
  app: Hono,
  contextHome: string,
  { selection }: ProjectRequest,
  ai: AiProviderService,
  enhancement: EnhancementService,
) {
  app.post("/api/ai/models", async (c) => {
    const project = await selection(c);
    if (!project) return c.json({ error: "Select a project." }, 400);
    return c.json(
      await ai.models(project, c.req.query("projectId"), c.req.raw.signal),
    );
  });
  app.post("/api/ai/preflight", bodyLimit({ maxSize: 2048 }), async (c) => {
    if (!enhancement.hasCapacity())
      return c.json({ error: "Too many pending requests." }, 429);
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      (input.start === undefined) !== (input.end === undefined) ||
      input.start === null ||
      input.end === null
    )
      return c.json({ error: "Invalid selection." }, 400);
    return c.json(
      await enhancement.preflight(target(c), input.start, input.end),
    );
  });
  app.post(
    "/api/ai/editor/preflight",
    bodyLimit({ maxSize: 64 * 1024 }),
    async (c) => {
      if (!enhancement.hasCapacity())
        return c.json({ error: "Too many pending requests." }, 429);
      const input = await c.req.json().catch(() => null);
      if (typeof input?.prompt !== "string" || !input.prompt.trim())
        return c.json({ error: "Enter a writing prompt." }, 400);
      return c.json(
        await enhancement.preflight(
          target(c),
          undefined,
          undefined,
          input.prompt,
        ),
      );
    },
  );
  app.use("/api/ai/proposal/:token", bodyLimit({ maxSize: 8192 }));
  app.on(["POST", "PUT", "DELETE"], "/api/ai/proposal/:token", async (c) => {
    const request = target(c),
      token = c.req.param("token");
    if (c.req.method === "DELETE") {
      await enhancement.cancel(request, token);
      return c.body(null, 204);
    }
    if (c.req.method === "PUT")
      return c.json(
        await enhancement.apply(request, token, async () => {
          const raw = await c.req.text();
          if (!raw) return undefined;
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            throw new ContextStoreError(400, "Invalid review.");
          }
        }),
      );
    return c.json(await enhancement.generate(request, token, c.req.raw.signal));
  });
  app.on(
    ["GET", "PUT", "DELETE"],
    "/api/ai/history",
    bodyLimit({ maxSize: 1024 }),
    async (c) => {
      const id = c.req.query("projectId");
      if (!id || !(await selection(c)))
        return c.json({ error: "Select a project." }, 400);
      if (c.req.method === "DELETE")
        return c.json(
          await aiHistory(contextHome, id, {
            remove: c.req.query("requestId") ?? null,
          }),
        );
      if (c.req.method === "PUT") {
        const data = await c.req.json().catch(() => null);
        if (typeof data?.enabled !== "boolean")
          return c.json({ error: "History preference required." }, 400);
        return c.json(
          await aiHistory(contextHome, id, { enabled: data.enabled }),
        );
      }
      return c.json(await aiHistory(contextHome, id));
    },
  );

  app.get("/api/ai/settings", async (c) => {
    const project = await selection(c);
    try {
      return c.json(
        await ai.status(
          project,
          project ? c.req.query("projectId") : undefined,
          c.req.query("provider"),
        ),
      );
    } catch {
      return c.json({ error: "Invalid AI configuration." }, 422);
    }
  });
  app.put(
    "/api/ai/credential",
    bodyLimit({ maxSize: 16 * 1024 }),
    async (c) => {
      const project = await selection(c);
      const id = c.req.query("projectId");
      if (project && !id)
        return c.json({ error: "Select a registered project." }, 400);
      const input: unknown = await c.req.json().catch(() => null);
      if (
        !input ||
        typeof input !== "object" ||
        !("apiKey" in input) ||
        !validAiKey(input.apiKey)
      )
        return c.json(
          { error: "Enter an API key without spaces or line breaks." },
          400,
        );
      await ai.saveCredential(project, id, c.req.query("provider"), {
        ...input,
        apiKey: input.apiKey,
      });
      return c.json({ saved: true });
    },
  );
  app.delete("/api/ai/credential", async (c) => {
    await ai.removeCredential(
      await selection(c),
      c.req.query("projectId"),
      c.req.query("provider"),
    );
    return c.json({ removed: true });
  });
}
