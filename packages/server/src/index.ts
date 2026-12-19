import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  contextProfiles,
  parseProfile,
  renderContextMarkdown,
  renderDiff,
} from "@contextant/core";
import {
  ContextStoreError,
  createContextStore,
  registeredProjects,
  initialize,
  setProjectProfile,
  projectRecords,
  inspectProject,
  addProject,
  listProjectTemplates,
  listReusableBlocks,
  readProjectTemplate,
  updateProject,
  unregisterProject,
  registerProject,
  loadWorkspace,
  discoverProject,
  safePath,
  resolveContextHome,
  exists,
} from "@contextant/storage";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { readFile, readdir, copyFile, constants } from "node:fs/promises";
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
    {
      project: string;
      plan: ExportChange[];
      includePrivate: boolean;
      expires: number;
    }
  >();
  let settingsWrite: Promise<unknown> = Promise.resolve();
  async function selection(c: Context) {
    const id = c.req.query("projectId");
    const legacyPath = c.req.query("project");
    const record = id
      ? (await projectRecords(contextHome)).find((row) => row.id === id)
      : undefined;
    if (id && (!record || (legacyPath && legacyPath !== record.path)))
      throw new ContextStoreError(404, "Unknown registered project");
    const project = record?.path ?? legacyPath;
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

  app.get("/api/project-directories", async (c) => {
    const input = c.req.query("path") || dirname(contextHome);
    if (
      !isAbsolute(input) ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(input))
    )
      return c.json({ error: "An absolute local directory is required." }, 400);
    const directory = await safePath(input);
    const children = (await readdir(directory, { withFileTypes: true }))
      .filter((child) => child.isDirectory() && !child.name.startsWith("."))
      .map((child) => join(directory, child.name))
      .sort();
    return c.json({ directory, parent: dirname(directory), children });
  });
  // Legacy path-based registration remains available at /api/projects.
  async function activeProjectFile() {
    return safePath(contextHome, join(contextHome, "ui-state.json"));
  }
  app.get("/api/active-project", async (c) => {
    const path = await activeProjectFile();
    if (!(await exists(path))) return c.json({ project: "" });
    const state = JSON.parse(await readFile(path, "utf8"));
    const records = await projectRecords(contextHome);
    const selected = records.find(
      (record) => record.id === state.projectId && record.available,
    );
    return c.json({
      project: selected?.path ?? "",
      projectId: selected?.id ?? "",
    });
  });
  app.put("/api/active-project", bodyLimit({ maxSize: 8192 }), async (c) => {
    const data = await c.req.json().catch(() => null);
    if (
      typeof data?.project !== "string" &&
      typeof data?.projectId !== "string"
    )
      return c.json({ error: "Project required." }, 400);
    const selected = (await projectRecords(contextHome)).find(
      (record) =>
        (data.projectId === undefined
          ? record.path === data.project
          : record.id === data.projectId) && record.available,
    );
    if ((data.projectId || data.project) && !selected)
      return c.json({ error: "Unknown project." }, 404);
    if (!(await exists(contextHome))) await initialize(contextHome, "global");
    await writeFileAtomic(
      await activeProjectFile(),
      JSON.stringify({ schema_version: 1, projectId: selected?.id ?? null }),
      0o600,
    );
    return c.json({
      project: selected?.path ?? "",
      projectId: selected?.id ?? "",
    });
  });
  app.get("/api/project-records", async (c) =>
    c.json({ projects: await projectRecords(contextHome) }),
  );
  app.post(
    "/api/project-records/inspect",
    bodyLimit({ maxSize: 8192 }),
    async (c) => {
      const data = await c.req.json().catch(() => null);
      if (typeof data?.path !== "string")
        return c.json({ error: "Directory required." }, 400);
      return c.json(await inspectProject(contextHome, data.path));
    },
  );
  app.post("/api/project-records", bodyLimit({ maxSize: 8192 }), async (c) => {
    const data = await c.req.json().catch(() => null);
    if (
      typeof data?.path !== "string" ||
      typeof data.name !== "string" ||
      typeof data.initialize !== "boolean" ||
      (data.inheritGlobal !== undefined &&
        typeof data.inheritGlobal !== "boolean")
    )
      return c.json(
        { error: "Directory, name and initialization decision required." },
        400,
      );
    const record = await addProject(contextHome, {
      path: data.path,
      name: data.name,
      initialize: data.initialize,
      inheritGlobal: data.inheritGlobal,
    });
    return c.json(record, 201);
  });
  app.patch(
    "/api/project-records/:id",
    bodyLimit({ maxSize: 8192 }),
    async (c) => {
      const data = await c.req.json().catch(() => null);
      if (
        !data ||
        (data.name === undefined && data.path === undefined) ||
        (data.name !== undefined && typeof data.name !== "string") ||
        (data.path !== undefined && typeof data.path !== "string")
      )
        return c.json({ error: "New name or directory required." }, 400);
      return c.json(
        await updateProject(contextHome, c.req.param("id"), {
          name: data.name,
          path: data.path,
        }),
      );
    },
  );
  app.delete("/api/project-records/:id", async (c) => {
    await unregisterProject(contextHome, c.req.param("id"));
    return c.body(null, 204);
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
  app.get("/api/profile", async (c) => {
    const dir = await selection(c);
    const workspace = await loadWorkspace({
      home: contextHome,
      dir,
      global: !dir,
    });
    return c.json({
      profile: workspace.profile,
      profiles: contextProfiles,
      blocks: workspace.blocks,
    });
  });
  app.put("/api/profile", bodyLimit({ maxSize: 8192 }), async (c) => {
    const dir = await selection(c);
    if (!dir) return c.json({ error: "Select a project." }, 400);
    const data = await c.req.json().catch(() => null);
    if (!contextProfiles.some((profile) => profile === data?.profile))
      return c.json({ error: "Unknown profile." }, 400);
    await setProjectProfile(dir, contextHome, parseProfile(data.profile));
    return c.json({ profile: data.profile });
  });
  app.get("/api/resolved", async (c) => {
    const project = await selection(c);
    const workspace = await loadWorkspace({
      home: contextHome,
      dir: project,
      global: !project,
    });
    return c.json({
      ...workspace,
      markdown: renderContextMarkdown(workspace.resolution),
    });
  });
  app.get("/api/templates", async (c) => {
    const name = c.req.query("name");
    return c.json(
      name
        ? { body: await readProjectTemplate(contextHome, name) }
        : {
            templates: await listProjectTemplates(contextHome),
            blocks: await listReusableBlocks(contextHome),
          },
    );
  });

  app.get("/api/overview", async (c) => {
    const records = await projectRecords(contextHome);
    async function summary(dir?: string) {
      try {
        const data = await loadWorkspace({
          home: contextHome,
          dir,
          global: !dir,
        });
        if (dir && data.project !== dir) return null;
        const scope = dir ? "project" : "global";
        return {
          documents:
            data.layers.find((layer) => layer.scope === scope)?.entries
              .length ?? 0,
          skills: data.skills
            .filter((skill) => skill.scope === scope)
            .map((skill) => skill.name),
          targets: data.targets,
        };
      } catch {
        return null;
      }
    }
    const [global, ...projects] = await Promise.all([
      summary(),
      ...records.map(async (record) => ({
        ...record,
        summary: record.available ? await summary(record.path) : null,
      })),
    ]);
    return c.json({ global, projects });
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
    try {
      parseConfiguration(source);
    } catch (error) {
      throw new ContextStoreError(
        422,
        error instanceof Error ? error.message : "Invalid configuration",
      );
    }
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
  async function getExport(project: string, includePrivate: boolean) {
    const workspace = await loadWorkspace({ home: contextHome, dir: project });
    if (workspace.project !== project)
      throw new ContextStoreError(412, "Project changed; review export again");
    try {
      const resolved = validateExport(workspace, includePrivate);
      const targets = workspace.targets.length
        ? workspace.targets
        : exportAdapters.map((adapter) => adapter.id);
      const output = exportAdapters
        .filter((adapter) => targets.includes(adapter.id))
        .flatMap((adapter) =>
          renderTargets(resolved, [adapter.id]).map((file) => ({
            ...file,
            target: adapter.id,
          })),
        );
      if (
        targets.some(
          (id) => !exportAdapters.some((adapter) => adapter.id === id),
        )
      )
        throw new Error("Unknown export target");
      const plan = await planExport(project, output);
      const files = output.map(({ path, target }) => {
        const change = plan.find(
          (item) => item.path === resolve(project, path),
        );
        return {
          path,
          target,
          existing: change ? change.before !== undefined : true,
          status: change ? "changed" : "up-to-date",
          diff: change?.diff,
        };
      });
      return { plan, files };
    } catch (error) {
      throw new ContextStoreError(
        422,
        error instanceof Error ? error.message : "Export validation failed.",
      );
    }
  }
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
    const includePrivate = c.req.query("includePrivate") === "true";
    const { plan, files } = await getExport(project, includePrivate);
    for (const [token, preview] of previews)
      if (preview.expires < Date.now()) previews.delete(token);
    if (previews.size >= 100)
      return c.json({ error: "Too many pending previews" }, 429);
    const token = randomUUID();
    previews.set(token, {
      project,
      plan,
      includePrivate,
      expires: Date.now() + 5 * 60_000,
    });
    return c.json({
      token,
      files,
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
    const current = await getExport(preview.project, preview.includePrivate);
    if (JSON.stringify(current.plan) !== JSON.stringify(preview.plan))
      return c.json(
        { error: "Context or destination changed; review export again" },
        412,
      );
    await applyExport(preview.project, preview.plan);
    return c.json({ written: preview.plan.length });
  });
  app.get("/api/contexts", async (c) =>
    c.json({ files: await (await getStore(c)).list() }),
  );
  app.post("/api/contexts", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "Use application/json." }, 415);
    const data = await c.req.json().catch(() => null);
    if (typeof data?.id !== "string")
      return c.json({ error: "Document name required." }, 400);
    const project = await selection(c);
    const path = await (
      await getStore(c)
    ).create(data.id, project ? "project" : "global");
    return c.json({ path }, 201);
  });
  app.get("/api/context", async (c) => {
    const { body, revision, metadata } = await (
      await getStore(c)
    ).read(getPath(c));
    c.header("ETag", revision);
    return c.json({ body, revision, metadata });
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
