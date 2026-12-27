import { ContextStoreError } from "@anything2context/storage";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ProjectRequest } from "@/shared/project-request";
import type { ContextService } from "@/services/context";
import { getPath } from "@/shared/http";
export function registerContext(
  app: Hono,
  { projectSelection }: ProjectRequest,
  context: ContextService,
) {
  app.get("/api/contexts", async (c) =>
    c.json(await (await context.getStore(await projectSelection(c))).list()),
  );
  app.post("/api/contexts", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "Use application/json." }, 415);
    const data = await c.req.json().catch(() => null);
    if (
      typeof data?.id !== "string" ||
      (data.folder !== undefined && typeof data.folder !== "string")
    )
      return c.json({ error: "Document name required." }, 400);
    const path = await context.create(
      await projectSelection(c),
      data.id,
      data.folder,
    );
    return c.json({ path }, 201);
  });
  app.post("/api/context-folders", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "Use application/json." }, 415);
    const data = await c.req.json().catch(() => null);
    if (
      typeof data?.name !== "string" ||
      (data.folder !== undefined && typeof data.folder !== "string")
    )
      return c.json({ error: "Folder name required." }, 400);
    const path = await (
      await context.getStore(await projectSelection(c))
    ).createFolder(data.name, data.folder);
    return c.json({ path }, 201);
  });
  for (const method of ["post", "put"] as const) {
    app[method](
      "/api/context/move",
      bodyLimit({ maxSize: 8192 }),
      async (c) => {
        const input = await c.req.json().catch(() => null);
        if (
          (input?.kind !== "document" && input?.kind !== "folder") ||
          typeof input.folder !== "string" ||
          (method === "put" && typeof input.token !== "string")
        )
          throw new ContextStoreError(
            400,
            "Choose and review a Context destination.",
          );
        const result = await context.move(
          await projectSelection(c),
          c.req.query("path"),
          input.folder,
          input.kind,
          method === "put" ? input.token : undefined,
        );
        return c.json(result);
      },
    );
  }
  app.post("/api/context/duplicate", async (c) => {
    const path = await context.duplicate(
      await projectSelection(c),
      c.req.query("path"),
    );
    return c.json({ path }, 201);
  });
  app.get("/api/context", async (c) => {
    const { body, revision, metadata } = await (
      await context.getStore(await projectSelection(c))
    ).read(getPath(c));
    c.header("ETag", revision);
    return c.json({ body, revision, metadata });
  });

  app.delete("/api/context", async (c) => {
    const trashPath = await context.trash(
      await projectSelection(c),
      c.req.query("path"),
    );
    return c.json({ trashPath });
  });
  app.delete("/api/context-folders", async (c) => {
    const store = await context.getStore(await projectSelection(c));
    return c.json({ trashPath: await store.moveToTrash(getPath(c), "folder") });
  });

  for (const [route, kind] of [
    ["/api/context", "document"],
    ["/api/context-folders", "folder"],
  ] as const) {
    app.patch(route, bodyLimit({ maxSize: 8192 }), async (c) => {
      if (
        c.req.header("content-type")?.split(";")[0]?.trim() !==
        "application/json"
      )
        return c.json({ error: "Use application/json." }, 415);
      const data = await c.req.json().catch(() => null);
      if (typeof data?.name !== "string")
        return c.json({ error: "Context item name required." }, 400);
      const path = await context.rename(
        await projectSelection(c),
        c.req.query("path"),
        data.name,
        kind,
      );
      return c.json({ path });
    });
  }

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
      return c.json({
        diff: await context.review(
          await projectSelection(c),
          path,
          revision,
          data.body,
        ),
      });
    }
    const savedRevision = await context.recordContextWrite(
      await projectSelection(c),
      path,
      revision,
      data.body,
    );
    c.header("ETag", savedRevision);
    return c.json({ revision: savedRevision });
  });
}
