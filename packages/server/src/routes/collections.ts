import { projectContextHome } from "@anything2context/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  collectionKind,
  createCollectionStore,
  ContextStoreError,
  registeredProjects,
  discoverProject,
} from "@anything2context/storage";

export function collectionRoutes(home: string) {
  const routes = new Hono();
  let writes: Promise<unknown> = Promise.resolve();
  async function store(c: Context) {
    const project = c.req.query("project");
    if (
      project &&
      (!(await registeredProjects(home)).includes(project) ||
        (await discoverProject(project, home)) !== project)
    )
      throw new ContextStoreError(
        404,
        "Project is not registered or available.",
      );
    return createCollectionStore(
      project ? projectContextHome(project) : home,
      Boolean(project),
      collectionKind(c.req.query("kind")),
    );
  }
  routes.get("/collections", async (c) => {
    const collection = await store(c);
    const name = c.req.query("name");
    return c.json(
      name
        ? { source: await collection.read(name) }
        : { files: await collection.list() },
    );
  });
  routes.put(
    "/collections",
    bodyLimit({ maxSize: 2 * 1024 * 1024 }),
    async (c) => {
      if (c.req.header("content-type")?.split(";")[0] !== "application/json")
        return c.json({ error: "JSON required." }, 415);
      const name = c.req.query("name");
      const data: unknown = await c.req.json().catch(() => null);
      if (
        !name ||
        !data ||
        typeof data !== "object" ||
        !("source" in data) ||
        typeof data.source !== "string" ||
        !("before" in data) ||
        !(typeof data.before === "string" || data.before === null)
      )
        return c.json(
          { error: "Filename, previous revision and Markdown required." },
          400,
        );
      const { source, before } = data;
      const job = writes.then(async () =>
        (await store(c)).save(name, source, before),
      );
      writes = job.catch(() => undefined);
      await job;
      return c.json({ saved: true });
    },
  );
  return routes;
}
