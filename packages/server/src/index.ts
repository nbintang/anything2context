import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { renderDiff } from "@contextant/core";
import {
  ContextStoreError,
  createContextStore,
  registeredProjects,
  registerProject,
  loadWorkspace,
  discoverProject,
  safePath,
  resolveContextHome,
  exists,
} from "@contextant/storage";
import { join } from "node:path";
import { readFile, copyFile, constants } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { exportAdapters, renderTargets } from "@contextant/adapters";
import { parseConfiguration, scanSecrets } from "@contextant/core";
import {
  planExport,
  applyExport,
  validateExport,
  writeFileAtomic,
  type ExportChange,
} from "@contextant/storage";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";

export function startUiServer(
  contextHome: string,
  uiRoot: string,
  port: number,
) {
  const app = createApp(contextHome, uiRoot);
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

export function createApp(contextHome: string, uiRoot: string) {
  contextHome = resolveContextHome(contextHome);
  const stores = new Map<string, ReturnType<typeof createContextStore>>();
  const previews = new Map<
    string,
    { project: string; plan: ExportChange[]; expires: number }
  >();
  let settingsWrite: Promise<unknown> = Promise.resolve();
  async function selection(c: Context) {
    const project = c.req.query("project");
    if (project && !(await registeredProjects(contextHome)).includes(project))
      throw new ContextStoreError(404, "Unknown registered project");
    if (project && (await discoverProject(project, contextHome)) !== project)
      throw new ContextStoreError(
        404,
        "Registered project is no longer initialized",
      );
    return project;
  }
  async function getStore(c: Context) {
    const project = await selection(c);
    const root = project ? join(project, ".contextant") : contextHome;
    await safePath(root);
    if (!stores.has(root)) stores.set(root, createContextStore(root));
    return stores.get(root)!;
  }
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

  app.get("/api/projects", async (c) =>
    c.json({ projects: await registeredProjects(contextHome) }),
  );
  app.post("/api/projects", async (c) => {
    const data: unknown = await c.req.json();
    if (
      !data ||
      typeof data !== "object" ||
      !("path" in data) ||
      typeof data.path !== "string"
    )
      return c.json({ error: "Project path required" }, 400);
    await registerProject(contextHome, data.path);
    return c.json({ projects: await registeredProjects(contextHome) });
  });
  app.get("/api/resolved", async (c) => {
    const project = await selection(c);
    return c.json(
      await loadWorkspace({
        home: contextHome,
        dir: project,
        global: !project,
      }),
    );
  });
  app.get("/api/settings", async (c) => {
    const project = await selection(c);
    const root = project ? join(project, ".contextant") : contextHome;
    const path = await safePath(root, join(root, "config.yaml"));
    return c.json({
      source: (await exists(path))
        ? await readFile(path, "utf8")
        : "schema_version: 1\n",
      path,
    });
  });
  app.put("/api/settings", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const project = await selection(c);
    const root = project ? join(project, ".contextant") : contextHome;
    const data: unknown = await c.req.json();
    if (
      !data ||
      typeof data !== "object" ||
      !("source" in data) ||
      typeof data.source !== "string" ||
      !("before" in data) ||
      typeof data.before !== "string"
    )
      return c.json({ error: "Source and previous revision required" }, 400);
    const source = data.source,
      before = data.before;
    parseConfiguration(source);
    if (scanSecrets(source).length)
      return c.json({ error: "Secrets are not allowed in configuration" }, 422);
    const operation = settingsWrite.then(async () => {
      const path = await safePath(root, join(root, "config.yaml"));
      const current = (await exists(path))
        ? await readFile(path, "utf8")
        : "schema_version: 1\n";
      if (current !== before)
        throw new ContextStoreError(
          412,
          "Configuration changed; reload before saving",
        );
      if (await exists(path)) {
        await safePath(root, `${path}.bak`);
        await copyFile(path, `${path}.bak`, constants.COPYFILE_EXCL).catch(
          (error) => {
            if (error.code !== "EEXIST") throw error;
          },
        );
      }
      await writeFileAtomic(path, source);
    });
    settingsWrite = operation.catch(() => undefined);
    await operation;
    return c.json({ source });
  });
  app.post("/api/export", async (c) => {
    const project = await selection(c);
    if (!project)
      return c.json(
        {
          error:
            "Select a registered project; use CLI for explicit global export",
        },
        400,
      );
    const workspace = await loadWorkspace({ home: contextHome, dir: project });
    const resolved = validateExport(
      workspace,
      c.req.query("includePrivate") === "true",
    );
    const targets = workspace.targets.length
      ? workspace.targets
      : exportAdapters.map((adapter) => adapter.id);
    if (
      targets.some((id) => !exportAdapters.some((adapter) => adapter.id === id))
    )
      return c.json({ error: "Unknown export target" }, 422);
    const plan = await planExport(project, renderTargets(resolved, targets));
    for (const [token, preview] of previews)
      if (preview.expires < Date.now()) previews.delete(token);
    if (previews.size >= 100)
      return c.json({ error: "Too many pending previews" }, 429);
    const token = randomUUID();
    previews.set(token, { project, plan, expires: Date.now() + 5 * 60_000 });
    return c.json({
      token,
      changes: plan.map(({ path, diff }) => ({ path, diff })),
    });
  });
  app.put("/api/export", async (c) => {
    const project = await selection(c);
    const token = c.req.header("if-match") ?? "";
    const preview = previews.get(token);
    if (!preview || preview.project !== project || preview.expires < Date.now())
      return c.json({ error: "Preview expired; review export again" }, 412);
    previews.delete(token);
    await applyExport(preview.project, preview.plan);
    return c.json({ written: preview.plan.length });
  });
  app.get("/api/contexts", async (c) =>
    c.json({ files: await (await getStore(c)).list() }),
  );
  app.get("/api/context", async (c) => {
    const { body, revision } = await (await getStore(c)).read(getPath(c));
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
    const store = await getStore(c);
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
