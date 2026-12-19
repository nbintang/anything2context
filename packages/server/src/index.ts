import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  contextProfiles,
  prepareMarkdownEnhancement,
  assembleEnhancedSections,
  parseProfile,
  reviewMarkdownEnhancement,
  renderContextMarkdown,
  renderDiff,
  inspectMemoryBank,
  memoryBankDraft,
} from "@contextant/core";
import {
  ContextStoreError,
  createContextStore,
  createProjectArchive,
  importProjectArchive,
  maxProjectImportBytes,
  projectArchiveName,
  writeFileAtomic,
  createSettingsStore,
  discoverModels,
  projectAiCredential,
  validAiKey,
  aiHistory,
  scanRepository,
  type AiEvent,
  generateProposal,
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
import { readFile, readdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { resolveAiSettings, scanSecrets } from "@contextant/core";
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
  const settings = createSettingsStore(contextHome);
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
  app.post("/api/projects/import", bodyLimit({ maxSize: maxProjectImportBytes }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/zip")
      return c.json({ error: "Select a Markdown ZIP archive." }, 415);
    const name = c.req.query("name");
    if (!name?.trim())
      return c.json({ error: "Enter a project name." }, 400);
    const archive = new Uint8Array(await c.req.arrayBuffer());
    return c.json(await importProjectArchive(contextHome, name, archive), 201);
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
  async function aiConfig(project: string) {
    try {
      return resolveAiSettings(
        await settings.readAi(contextHome),
        await settings.readAi(join(project, ".contextant")),
      );
    } catch {
      throw new ContextStoreError(422, "Invalid AI configuration.");
    }
  }
  function matchingCredential(
    ai: ReturnType<typeof resolveAiSettings>,
    credential: Awaited<ReturnType<typeof projectAiCredential>>,
  ) {
    if (
      credential &&
      credential.provider === ai.id &&
      credential.endpoint === ai.provider?.endpoint
    )
      return credential;
  }
  const pending = new Map<
    string,
    {
      project: string;
      id: string;
      path: string;
      revision: string;
      binding: string;
      start: number;
      end: number;
      expires: number;
      state: "preview" | "running" | "review";
      controller: AbortController;
      proposal?: string;
      event: AiEvent;
    }
  >();
  function expireAi() {
    for (const [token, row] of pending)
      if (row.expires <= Date.now()) {
        row.controller.abort();
        pending.delete(token);
      }
  }
  async function prepareAi(
    c: Context,
    start?: number,
    end?: number,
    mode: AiEvent["mode"] = start === undefined ? "document" : "selection",
  ) {
    const project = await selection(c);
    const id = c.req.query("projectId");
    if (!project || !id)
      throw new ContextStoreError(400, "Select a registered project.");
    const ai = await aiConfig(project);
    if (!ai.enabled || !ai.provider || !ai.model)
      throw new ContextStoreError(
        422,
        "AI disabled or provider/model unavailable.",
      );
    const credential = matchingCredential(
      ai,
      await projectAiCredential(contextHome, id),
    );
    const path = getPath(c);
    const revision = c.req.header("if-match") ?? "";
    const doc = await (await getStore(c)).readVersion(path, revision);
    if (!ai.provider.local && doc.metadata.visibility === "private")
      throw new ContextStoreError(422, "Private document excluded.");
    const a = start ?? 0,
      b = end ?? doc.body.length;
    if (
      !Number.isSafeInteger(a) ||
      !Number.isSafeInteger(b) ||
      a < 0 ||
      b <= a ||
      b > doc.body.length
    )
      throw new ContextStoreError(400, "Invalid selection.");
    const content = doc.body.slice(a, b);
    // Retain surrounding assignment syntax when only a credential value is selected.
    const lineStart =
      Math.max(
        doc.body.lastIndexOf("\n", a - 1),
        doc.body.lastIndexOf("\r", a - 1),
      ) + 1;
    const nextBreak = doc.body.slice(b).search(/[\r\n]/);
    if (
      scanSecrets(
        doc.body.slice(lineStart, nextBreak === -1 ? undefined : b + nextBreak),
      ).length ||
      scanSecrets(content).length
    )
      throw new ContextStoreError(422, "Secret detected.");
    const editing = prepareMarkdownEnhancement(doc.body, { start: a, end: b }, mode);
    const payload = {
      model: ai.model,
      ...(ai.provider.streaming ? { stream: true } : {}),
      messages: [
        {
          role: "system",
          content: editing.instruction,
        },
        { role: "user", content: editing.content },
      ],
    };
    return {
      project,
      id,
      path,
      revision,
      start: a,
      end: b,
      mode,
      ai,
      provider: ai.provider,
      sections: editing.sections,
      projectKey: credential?.apiKey,
      body: doc.body,
      payload,
      binding: JSON.stringify([ai, payload, credential?.revision]),
    };
  }
  app.post("/api/ai/models", async (c) => {
    const project = await selection(c);
    if (!project) return c.json({ error: "Select a project." }, 400);
    const ai = await aiConfig(project);
    if (!ai.enabled || !ai.provider)
      return c.json({ error: "AI disabled." }, 422);
    const id = c.req.query("projectId");
    const credential =
      id && matchingCredential(ai, await projectAiCredential(contextHome, id));
    return c.json({
      models: await discoverModels(
        ai.provider,
        AbortSignal.timeout(15000),
        credential ? credential.apiKey : undefined,
      ),
      capabilities: {
        modelListing: "verified",
        generation: "unknown",
        streaming: "unknown",
      },
    });
  });
  app.post("/api/ai/preflight", bodyLimit({ maxSize: 2048 }), async (c) => {
    expireAi();
    if (pending.size >= 32)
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
    const { project, id, path, revision, start, end, mode, ai, payload, binding } =
      await prepareAi(c, input.start, input.end);
    const token = randomUUID();
    pending.set(token, {
      project,
      id,
      path,
      revision,
      start,
      end,
      binding,
      event: {
        requestId: token,
        projectId: id,
        provider: String(ai.id),
        model: payload.model,
        mode,
        timestamp: Date.now(),
        status: "running",
      },
      state: "preview",
      expires: Date.now() + 300000,
      controller: new AbortController(),
    });
    setTimeout(expireAi, 300001).unref();
    return c.json({
      token,
      path,
      revision,
      endpoint: ai.provider?.endpoint,
      exclusions: [
        "Other documents",
        ...(mode === "selection" ? ["Unselected text"] : []),
      ],
      payload,
      estimatedTokens: Math.ceil(JSON.stringify(payload).length / 4),
      estimatedCost: null,
      secretFindings: 0,
    });
  });
  app.on(["POST", "PUT", "DELETE"], "/api/ai/proposal/:token", async (c) => {
    expireAi();
    const token = c.req.param("token"),
      row = pending.get(token);
    if (
      !row ||
      row.id !== c.req.query("projectId") ||
      row.project !== (await selection(c)) ||
      row.path !== getPath(c) ||
      row.revision !== c.req.header("if-match")
    )
      return c.json({ error: "Expired or stale request." }, 412);
    if (c.req.method === "DELETE") {
      row.controller.abort();
      pending.delete(token);
      return c.body(null, 204);
    }
    const p = await prepareAi(c, row.start, row.end, row.event.mode);
    if (row.binding !== p.binding || pending.get(token) !== row)
      return c.json({ error: "Review configuration again." }, 412);
    if (c.req.method === "PUT") {
      if (row.state !== "review" || !row.proposal)
        return c.json({ error: "Review required." }, 412);
      pending.delete(token);
      if (scanSecrets(row.proposal).length)
        return c.json({ error: "Secret detected." }, 422);
      const revision = await (
        await getStore(c)
      ).write(row.path, row.revision, row.proposal);
      await aiHistory(contextHome, row.id, {
        event: { ...row.event, status: "applied", timestamp: Date.now() },
      });
      return c.json({ revision });
    }
    if (row.state !== "preview")
      return c.json({ error: "Fresh preflight required." }, 412);
    row.state = "running";
    const record = (status: AiEvent["status"]) =>
      aiHistory(contextHome, row.id, {
        event: { ...row.event, timestamp: Date.now(), status },
      });

    const signal = AbortSignal.any([
      row.controller.signal,
      AbortSignal.timeout(30000),
      c.req.raw.signal,
    ]);
    try {
      await record("running");
      const authorized = await prepareAi(c, row.start, row.end, row.event.mode);
      if (authorized.binding !== row.binding)
        throw new ContextStoreError(412, "Request changed.");
      signal.throwIfAborted();
      const { text, usage } = await generateProposal(
        authorized.provider,
        authorized.payload,
        signal,
        authorized.projectKey,
      );
      row.event.usage = usage;
      row.event.costEstimated = false;
      const current = await prepareAi(c, row.start, row.end, row.event.mode);
      if (
        signal.aborted ||
        pending.get(token) !== row ||
        current.binding !== row.binding
      )
        throw new ContextStoreError(412, "Request changed.");
      const replacement = p.sections.length
        ? assembleEnhancedSections(p.body, p.sections, text)
        : text;
      if (replacement === undefined)
        throw new ContextStoreError(
          422,
          "Invalid proposal: the provider did not return one edit per section. Try Enhance selection on a paragraph or choose a different model.",
        );
      const review = reviewMarkdownEnhancement(p.body, replacement, row, row.event.mode);
      if ("error" in review) throw new ContextStoreError(422, review.error);
      const { proposal } = review;
      if (scanSecrets(proposal).length)
        throw new ContextStoreError(422, "Secret detected in proposal.");
      row.proposal = proposal;
      await record("review");
      signal.throwIfAborted();
      row.state = "review";
      return c.json({ diff: preview(p.body, proposal) });
    } catch (error) {
      pending.delete(token);
      row.event.errorCategory = signal.aborted
        ? signal.reason?.name === "TimeoutError"
          ? "timeout"
          : "cancelled"
        : error instanceof ContextStoreError && error.status === 412
          ? "stale"
          : error instanceof Error && /credentials/i.test(error.message)
            ? "credentials"
            : error instanceof Error && /rate limit/i.test(error.message)
              ? "rate-limit"
              : error instanceof Error &&
                  /Invalid proposal|Invalid provider response|too large/i.test(
                    error.message,
                  )
                ? "invalid-response"
                : error instanceof Error && /transport/i.test(error.message)
                  ? "transport"
                  : "provider";
      await record(
        signal.aborted
          ? signal.reason?.name === "TimeoutError"
            ? "timeout"
            : "cancelled"
          : error instanceof ContextStoreError && error.status === 412
            ? "stale"
            : "failed",
      );
      if (signal.aborted)
        throw new ContextStoreError(
          422,
          signal.reason?.name === "TimeoutError"
            ? "Provider did not finish within 30 seconds."
            : "Request cancelled.",
        );
      throw error;
    }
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
  app.post("/api/builder", bodyLimit({ maxSize: 2048 }), async (c) => {
    const project = await selection(c);
    if (!project) return c.json({ error: "Select a project." }, 400);
    const doc = await (
      await getStore(c)
    ).readVersion(getPath(c), c.req.header("if-match") ?? "");
    const data = await c.req.json().catch(() => null);
    if (!data || typeof data !== "object")
      return c.json({ error: "Invalid review." }, 400);
    const facts = await scanRepository(project);
    const review = inspectMemoryBank(doc.body, facts);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(review))
      .digest("hex");
    if (data.action === "review") return c.json({ ...review, fingerprint });
    if (data.fingerprint !== fingerprint)
      return c.json(
        { error: "Repository evidence changed. Review again." },
        412,
      );
    if (review.conflict)
      return c.json(
        { error: "Resolve conflicting evidence in Markdown." },
        412,
      );
    if (
      !["update", "ignore", "intentional"].includes(data.action) ||
      (data.action !== "update" &&
        !review.findings.some((f) => f.path === data.path))
    )
      return c.json({ error: "Invalid finding." }, 400);
    return c.json({
      body: memoryBankDraft(
        doc.body,
        facts,
        data.action === "update"
          ? undefined
          : { path: data.path, action: data.action },
      ),
    });
  });
  app.get("/api/ai/settings", async (c) => {
    const project = await selection(c);
    const id = c.req.query("projectId");
    try {
      const ai = resolveAiSettings(
        await settings.readAi(contextHome),
        project ? await settings.readAi(join(project, ".contextant")) : {},
      );
      const credential =
        project && id ? await projectAiCredential(contextHome, id) : undefined;
      return c.json({
        enabled: ai.enabled,
        requiresApproval: ai.requiresApproval,
        endpoint: ai.provider?.endpoint,
        providerId: ai.id,
        hasProjectKey: !!credential,
        projectKeyActive: !!matchingCredential(ai, credential),
        model: ai.model,
      });
    } catch {
      return c.json({ error: "Invalid AI configuration." }, 422);
    }
  });
  app.put("/api/ai/credential", bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const project = await selection(c);
    const id = c.req.query("projectId");
    if (!project || !id)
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
    const ai = await aiConfig(project);
    if (
      typeof ai.id !== "string" ||
      !ai.provider ||
      !("provider" in input) ||
      input.provider !== ai.id ||
      !("endpoint" in input) ||
      input.endpoint !== ai.provider.endpoint
    )
      return c.json(
        { error: "Provider changed. Reload settings before saving the API key." },
        412,
      );
    await projectAiCredential(contextHome, id, {
      provider: ai.id,
      endpoint: ai.provider.endpoint,
      apiKey: input.apiKey,
    });
    return c.json({ saved: true });
  });
  app.delete("/api/ai/credential", async (c) => {
    const project = await selection(c);
    const id = c.req.query("projectId");
    if (!project || !id)
      return c.json({ error: "Select a registered project." }, 400);
    await projectAiCredential(contextHome, id, "remove");
    return c.json({ removed: true });
  });
  app.get("/api/settings", async (c) => {
    return c.json(
      await settings.getRaw(await selection(c), c.req.query("section") === "ai"),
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
  app.post("/api/settings/form", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const input: unknown = await c.req.json().catch(() => null);
    return c.json(
      await settings.review(await selection(c), settingsSection(c), input),
    );
  });
  app.put("/api/settings/form", bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const input: unknown = await c.req.json().catch(() => null);
    await settings.apply(
      await selection(c),
      settingsSection(c),
      input,
      c.req.header("If-Match"),
    );
    return c.json({ saved: true });
  });
  app.post("/api/projects/archive", bodyLimit({ maxSize: 1024 }), async (c) => {
    if (!c.req.query("projectId"))
      return c.json({ error: "Select a registered project." }, 400);
    const project = await selection(c);
    if (!project) return c.json({ error: "Select a registered project." }, 400);
    const input: unknown = await c.req.json().catch(() => null);
    if (
      !input ||
      typeof input !== "object" ||
      !("includePrivate" in input) ||
      typeof input.includePrivate !== "boolean"
    )
      return c.json({ error: "Specify whether to include private Markdown." }, 400);
    const archive = await createProjectArchive(project, {
      exclude: [contextHome, ...(await registeredProjects(contextHome))],
      includePrivate: input.includePrivate,
    });
    return new Response(Uint8Array.from(archive), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${projectArchiveName(project)}"`,
      },
    });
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
