import { ContextStoreError, instructionStore } from "@anything2context/storage";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { instructionProposal } from "@anything2context/core";
import type { ProjectRequest } from "@/shared/project-request";

export function registerInstructions(
  app: Hono,
  home: string,
  projects: ProjectRequest,
) {
  app.get("/api/instructions", async (c) => {
    const store = await instructionStore(
      home,
      await projects.selectedProject(c),
    );
    const path = c.req.query("path");
    if (path !== undefined) {
      const { bom: _bom, ...doc } = await store.read(path);
      return c.json(doc);
    }
    return c.json(await store.list());
  });
  app.delete("/api/instructions", async (c) => {
    const parsed = instructionProposal
      .pick({ path: true, revision: true })
      .safeParse({
        path: c.req.query("path"),
        revision: c.req.header("If-Match"),
      });
    if (!parsed.success || parsed.data.revision === null)
      throw new ContextStoreError(
        400,
        "An instruction path and revision are required.",
      );
    const store = await instructionStore(
      home,
      await projects.selectedProject(c),
    );
    return c.json(await store.trash(parsed.data.path, parsed.data.revision));
  });
  app.post(
    "/api/instructions/review",
    bodyLimit({ maxSize: 768 * 1024 }),
    async (c) => {
      const root = await projects.selectedProject(c);
      const parsed = instructionProposal.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success)
        throw new ContextStoreError(400, "Invalid instruction review request.");
      const { path, content, revision, token, sharedFrom } = parsed.data;
      const store = await instructionStore(home, root);
      return c.json(
        token === undefined
          ? await store.preview(path, content, revision, sharedFrom)
          : await store.apply(path, content, revision, token, sharedFrom),
      );
    },
  );
}
