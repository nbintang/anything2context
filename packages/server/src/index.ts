import { projectContextHome } from "@anything2context/storage";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import {
  contextProfiles,
  prepareMarkdownEnhancement,
  enhancementResponseInstruction,
  assembleEnhancedSections,
  applyTextChanges,
  textChanges,
  type TextChange,
  parseProfile,
  reviewMarkdownEnhancement,
  renderContextMarkdown,
  renderDiff,
  setSkillActivation,
} from "@anything2context/core";
import {
  ContextStoreError,
  createContextStore,
  createProjectArchive,
  scanProjectSkills,
  previewProjectSkills,
  applyProjectSkills,
  manageProjectSkills,
  readManagedSkill,
  createProjectSkill,
  updateSkillDocument,
  changeManagedSkillActivation,
  copyManagedSkill,
  changeSkillPackage,
  changeProjectSkillFolder,
  importSkillArchive,
  importProjectArchive,
  maxProjectImportBytes,
  projectArchiveName,
  writeFileAtomic,
  createSettingsStore,
  createAIProvider,
  type AIRequest,
  globalAiCredential,
  projectAiCredential,
  validAiKey,
  aiHistory,
  type AiEvent,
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
  loadWorkspaceSummary,
  recentWorkspaceActivity,
  recordWorkspaceActivity,
  findRegisteredProject,
  safePath,
  resolveContextHome,
  exists,
  createDashboardAuthStore,
} from "@anything2context/storage";
import { basename, dirname, isAbsolute, join } from "node:path";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolveAiSettings, scanSecrets } from "@anything2context/core";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { managedSkillRoutes } from "./managed-skill-routes.js";
import { backupRoutes } from "./backup-routes.js";
import { configureDashboardAuth, dashboardAccess, type DashboardAccess } from "./dashboard-auth.js";

export { dashboardAccess };

export async function startUiServer(
  contextHome: string,
  uiRoot: string,
  port: number,
  access = dashboardAccess(),
  version = "development",
) {
  if (access.bind !== "127.0.0.1" && !access.origin)
    throw new Error("Local UI must bind to 127.0.0.1.");
  if (access.origin) {
    const state = await createDashboardAuthStore(resolveContextHome(contextHome)).read();
    if (!state.enabled || !state.password)
      throw new Error("Set a dashboard password with a2c auth set-password before starting remote UI.");
  }
  const app = createApp(contextHome, uiRoot, access, version);
  return new Promise<number>((resolve, reject) => {
    const server = serve(
      { fetch: app.fetch, hostname: access.bind, port },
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
  return renderDiff(before, after) || "Perubahan akhir baris";
}

export function createApp(contextHome: string, uiRoot: string, access: DashboardAccess = { bind: "127.0.0.1" }, version = "development") {
  contextHome = resolveContextHome(contextHome);
  const stores = new Map<string, ReturnType<typeof createContextStore>>();
  const settings = createSettingsStore(contextHome);
  async function projectSelection(c: Context) {
    const id = c.req.query("projectId");
    const legacyPath = c.req.query("project");
    if (!id && !legacyPath) return undefined;
    const record = await findRegisteredProject(contextHome, {
      id,
      path: legacyPath,
    });
    if (!record) throw new ContextStoreError(404, "Unknown registered project");
    if (!record.available)
      throw new ContextStoreError(
        404,
        "Registered project is no longer initialized",
      );
    return record;
  }
  async function selection(c: Context) {
    return (await projectSelection(c))?.path;
  }
  async function contextTarget(c: Context) {
    const project = await projectSelection(c);
    if (!project)
      throw new ContextStoreError(400, "Select a project to access Context.");
    const root = projectContextHome(project.path);
    await safePath(root);
    if (!stores.has(root)) stores.set(root, createContextStore(root));
    return { project, store: stores.get(root)! };
  }
  async function getStore(c: Context) {
    return (await contextTarget(c)).store;
  }
  async function recordContextWrite(
    c: Context,
    path: string,
    revision: string,
    body: string,
  ) {
    const target = await contextTarget(c);
    const saved = await target.store.write(path, revision, body);
    if (saved !== revision)
      await recordWorkspaceActivity(
        contextHome,
        "context-updated",
        target.project,
        [basename(path)],
      );
    return saved;
  }
  const app = new Hono();

  configureDashboardAuth(app, createDashboardAuthStore(contextHome), access);
  app.route("/api", backupRoutes(contextHome, version));
  app.route("/api/managed-skills", managedSkillRoutes(contextHome));

  app.onError((error, c) => {
    if (error instanceof ContextStoreError)
      return c.json({ error: error.message }, error.status);
    console.error("Anything2Context gagal menangani permintaan.", error.name);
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
    const selected = await findRegisteredProject(contextHome, {
      id: typeof data.projectId === "string" ? data.projectId : undefined,
      path: data.projectId === undefined && typeof data.project === "string" ? data.project : undefined,
    });
    if ((data.projectId || data.project) && !selected?.available)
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
    const mode = c.req.query("mode") ?? "context";
    if (mode !== "context" && mode !== "skills" && mode !== "both")
      return c.json({ error: "Choose context, skills, or both." }, 400);
    return c.json(await importProjectArchive(contextHome, name, archive, mode), 201);
  });
  app.get("/api/profile", async (c) => {
    const dir = await selection(c);
    if (!dir) return c.json({ error: "Select a project." }, 400);
    const workspace = await loadWorkspace({
      home: contextHome,
      dir,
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
    try {
      const project = await selection(c);
      if (!project) return c.json({ error: "Select a project to access Context." }, 400);
      const workspace = await loadWorkspace({ home: contextHome, dir: project });
      if (workspace.project !== project)
        throw new ContextStoreError(404, "The selected project is no longer initialized.");
      return c.json({
        ...workspace,
        markdown: renderContextMarkdown(workspace.resolution),
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        throw new ContextStoreError(404, "Project Context changed on disk. Refresh to review the current files.");
      throw error;
    }
  });
  app.get("/api/skills", async (c) => {
    const dir = await selection(c);
    const { skills } = await loadWorkspace({
      home: contextHome,
      dir,
      global: !dir,
    });
    return c.json({ skills });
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
        return await loadWorkspaceSummary(contextHome, dir);
      } catch {
        return null;
      }
    }
    const [activity, global, ...projects] = await Promise.all([
      recentWorkspaceActivity(contextHome).catch(() => null),
      summary(),
      ...records.map(async (record) => ({
        ...record,
        summary: record.available ? await summary(record.path) : null,
      })),
    ]);
    return c.json({ global, projects, activity });
  });
  async function aiConfig(project?: string, globalProvider?: string) {
    try {
      return resolveAiSettings(
        await settings.readAi(contextHome),
        project
          ? await settings.readAi(projectContextHome(project))
          : globalProvider === undefined
            ? {}
            : { ai: { provider: globalProvider } },
      );
    } catch {
      throw new ContextStoreError(422, "Invalid AI configuration.");
    }
  }
  function aiAccessError(ai: ReturnType<typeof resolveAiSettings>) {
    if (ai.enabled) return undefined;
    if (ai.policies.includes("disabled"))
      return "AI is disabled. Check the Global and Project AI privacy policies.";
    if (!ai.provider)
      return "Select a provider in Global Settings or Project Settings under AI Providers.";
    if (ai.policies.includes("local-only") && !ai.provider.local)
      return "Local Only blocks this external provider. Check the Global and Project AI privacy policies.";
    return "Trusted Providers excludes this provider. Add it to the trusted provider list in Global Settings.";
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
  async function aiCredentials(
    ai: ReturnType<typeof resolveAiSettings>,
    projectId?: string,
  ) {
    const projectKey = projectId
      ? await projectAiCredential(contextHome, projectId)
      : undefined;
    const activeProjectKey = matchingCredential(ai, projectKey);
    const globalKey =
      !activeProjectKey && typeof ai.id === "string"
        ? await globalAiCredential(contextHome, ai.id)
        : undefined;
    const activeGlobalKey = matchingCredential(ai, globalKey);
    return {
      projectKey,
      activeProjectKey,
      globalKey,
      activeGlobalKey,
      active: activeProjectKey ?? activeGlobalKey,
    };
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
      changes?: TextChange[];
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
    if (!ai.enabled || !ai.provider)
      throw new ContextStoreError(422, aiAccessError(ai) ?? "AI disabled.");
    if (!ai.model)
      throw new ContextStoreError(
        422,
        "Set a default model in Global Settings or a model override in Project Settings.",
      );
    const { active: credential } = await aiCredentials(ai, id);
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
    const editing = prepareMarkdownEnhancement(
      doc.body,
      { start: a, end: b },
      mode,
    );
    if (!editing.content.trim())
      throw new ContextStoreError(
        422,
        "No editable prose in this selection or document. Select text around the code or links.",
      );
    if (
      editing.sections.some(
        ({ start, end }) => scanSecrets(doc.body.slice(start, end)).length,
      )
    )
      throw new ContextStoreError(422, "Secret detected.");
    const provider = createAIProvider(
      String(ai.id),
      ai.provider,
      credential?.apiKey,
    );
    const capabilities = provider.getCapabilities(ai.model);
    const payload: AIRequest & { stream?: true } = {
      model: ai.model,
      ...(capabilities.streaming ? { stream: true } : {}),
      responseFormat: capabilities.structuredOutput
        ? "json-schema"
        : "json-text",
      temperature: ai.provider.temperature,
      maxOutputTokens: ai.provider.maxOutputTokens,
      messages: [
        {
          role: "system",
          content: editing.instruction + "\n" + enhancementResponseInstruction,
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
      provider,
      sections: editing.sections,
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
      return c.json({ error: aiAccessError(ai) ?? "AI disabled." }, 422);
    const id = c.req.query("projectId");
    const { active: credential } = await aiCredentials(ai, id);
    const provider = createAIProvider(
      String(ai.id),
      ai.provider,
      credential?.apiKey,
    );
    return c.json({
      models: await provider.listModels(
        AbortSignal.any([AbortSignal.timeout(15000), c.req.raw.signal]),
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
    const {
      project,
      id,
      path,
      revision,
      start,
      end,
      mode,
      ai,
      payload,
      binding,
      sections,
    } = await prepareAi(c, input.start, input.end);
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
        ...(sections.some(({ protection }) => protection)
          ? ["Protected Markdown code and links"]
          : []),
      ],
      payload,
      estimatedTokens: Math.ceil(JSON.stringify(payload).length / 4),
      estimatedCost: null,
      secretFindings: 0,
    });
  });
  app.use("/api/ai/proposal/:token", bodyLimit({ maxSize: 8192 }));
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
      if (
        row.state !== "review" ||
        row.proposal === undefined ||
        !row.changes?.length
      )
        return c.json({ error: "Review required." }, 412);
      const raw = await c.req.text();
      let proposal = row.proposal;
      if (raw) {
        let input: unknown;
        try {
          input = JSON.parse(raw);
        } catch {
          return c.json({ error: "Invalid review." }, 400);
        }
        if (!input || typeof input !== "object" || Array.isArray(input))
          return c.json({ error: "Invalid review." }, 400);
        if (Object.keys(input).length) {
          const selected = "changes" in input ? input.changes : undefined;
          const changes = row.changes;
          if (
            !Array.isArray(selected) ||
            selected.length === 0 ||
            selected.length > changes.length ||
            !selected.every(
              (index: unknown) =>
                typeof index === "number" &&
                Number.isSafeInteger(index) &&
                index >= 0 &&
                index < changes.length,
            ) ||
            new Set(selected).size !== selected.length
          )
            return c.json({ error: "Select valid reviewed changes." }, 400);
          const indices = new Set<number>(selected);
          proposal = applyTextChanges(
            p.body,
            changes.filter((_, index) => indices.has(index)),
          );
          const review = reviewMarkdownEnhancement(
            p.body,
            proposal,
            { start: 0, end: p.body.length },
            "selection",
          );
          if ("error" in review) throw new ContextStoreError(422, review.error);
        }
      }
      if (pending.get(token) !== row)
        return c.json({ error: "Expired or stale request." }, 412);
      pending.delete(token);
      if (scanSecrets(proposal).length)
        return c.json({ error: "Secret detected." }, 422);
      const revision = await recordContextWrite(
        c,
        row.path,
        row.revision,
        proposal,
      );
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
      const generate = authorized.payload.stream
        ? authorized.provider.stream
        : authorized.provider.generate;
      const { output, usage, provider, model } = await generate(
        authorized.payload,
        signal,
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
      if (!output)
        throw new ContextStoreError(
          422,
          "Invalid proposal: missing model output.",
        );
      const replacement = p.sections.length
        ? assembleEnhancedSections(p.body, p.sections, output.edits)
        : output.edits.length === 1
          ? output.edits[0]
          : undefined;
      if (replacement === undefined)
        throw new ContextStoreError(
          422,
          "Invalid proposal: the provider did not preserve the editable sections or protected Markdown markers. Try Enhance selection on a paragraph or choose a different model.",
        );
      const review = reviewMarkdownEnhancement(
        p.body,
        replacement,
        p.sections.length ? { start: 0, end: p.body.length } : row,
        row.event.mode,
      );
      if ("error" in review) throw new ContextStoreError(422, review.error);
      const { proposal } = review;
      const { summary, recommendations, warnings, conflicts } = output;
      if (
        [proposal, summary, ...recommendations, ...warnings, ...conflicts].some(
          (value) => scanSecrets(value).length,
        )
      )
        throw new ContextStoreError(422, "Secret detected in proposal.");
      row.proposal = proposal;
      const changes = textChanges(p.body, proposal);
      row.changes = changes;
      await record("review");
      signal.throwIfAborted();
      row.state = "review";
      return c.json({
        diff: preview(p.body, proposal),
        changes: changes.map(({ start, end, replacement }) =>
          preview(p.body.slice(start, end), replacement),
        ),
        summary,
        recommendations,
        warnings,
        conflicts,
        usage,
        provider,
        model,
      });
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
  app.get("/api/ai/settings", async (c) => {
    const project = await selection(c);
    try {
      const ai = await aiConfig(project, c.req.query("provider"));
      const { projectKey, activeProjectKey, globalKey, activeGlobalKey } =
        await aiCredentials(ai, project ? c.req.query("projectId") : undefined);
      return c.json({
        enabled: ai.enabled,
        disabledReason: aiAccessError(ai),
        requiresApproval: ai.requiresApproval,
        endpoint: ai.provider?.endpoint,
        providerId: ai.id,
        hasProjectKey: !!projectKey,
        projectKeyActive: !!activeProjectKey,
        hasGlobalKey: !!globalKey,
        keySource: activeProjectKey
          ? "project"
          : activeGlobalKey
            ? "global"
            : ai.provider?.credentialEnv &&
                process.env[ai.provider.credentialEnv]
              ? "environment"
              : undefined,
        model: ai.model,
      });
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
      const ai = await aiConfig(project, c.req.query("provider"));
      if (
        typeof ai.id !== "string" ||
        !ai.provider ||
        !("provider" in input) ||
        input.provider !== ai.id ||
        !("endpoint" in input) ||
        input.endpoint !== ai.provider.endpoint
      )
        return c.json(
          {
            error:
              "Provider changed. Reload settings before saving the API key.",
          },
          412,
        );
      const change = {
        provider: ai.id,
        endpoint: ai.provider.endpoint,
        apiKey: input.apiKey,
      };
      if (project && id) await projectAiCredential(contextHome, id, change);
      else await globalAiCredential(contextHome, ai.id, change);
      return c.json({ saved: true });
    },
  );
  app.delete("/api/ai/credential", async (c) => {
    const project = await selection(c);
    const id = c.req.query("projectId");
    if (project) {
      if (!id) return c.json({ error: "Select a registered project." }, 400);
      await projectAiCredential(contextHome, id, "remove");
    } else {
      const ai = await aiConfig(undefined, c.req.query("provider"));
      if (typeof ai.id !== "string")
        return c.json({ error: "Select a global provider." }, 400);
      await globalAiCredential(contextHome, ai.id, "remove");
    }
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
  async function selectedRecord(c: Context) {
    const project = await projectSelection(c);
    if (!project || !c.req.query("projectId"))
      throw new ContextStoreError(400, "Select a registered project.");
    return project;
  }

  async function selectedProject(c: Context) {
    return (await selectedRecord(c)).path;
  }

  app.get("/api/projects/skill-sources", async (c) =>
    c.json(await scanProjectSkills(await selectedProject(c), c.req.queries("custom"))),
  );
  app.get("/api/projects/skills", async (c) =>
    c.json(await manageProjectSkills(await selectedProject(c))),
  );
  app.post(
    "/api/projects/skills/import",
    bodyLimit({ maxSize: maxProjectImportBytes }),
    async (c) => {
      const project = await selectedRecord(c);
      if (c.req.header("content-type") !== "application/zip")
        return c.json(
          { error: "Choose a ZIP with complete skill packages." },
          415,
        );
      const resolution = c.req.query("resolution");
      const token = c.req.header("If-Match");
      if (
        (resolution !== undefined || token !== undefined) &&
        ((resolution !== "overwrite" && resolution !== "duplicate") || !token)
      )
        return c.json({ error: "Approve a skill import preview first." }, 400);
      const review =
        token && (resolution === "overwrite" || resolution === "duplicate")
          ? ({ resolution, token } as const)
          : undefined;
      const result = await importSkillArchive(
        project.path,
        new Uint8Array(await c.req.arrayBuffer()),
        review,
      );
      if ("conflicts" in result) return c.json(result);
      await recordWorkspaceActivity(
        contextHome,
        "skill-imported",
        project,
        result.imported.map((path) => basename(path)),
      );
      return c.json(result, 201);
    },
  );
  app.post("/api/projects/skill/copy", bodyLimit({ maxSize: 4096 }), async (c) => {
    const project = await selectedRecord(c);
    const input = await c.req.json().catch(() => null);
    if (typeof input?.name !== "string") throw new ContextStoreError(400, "Choose a destination skill name.");
    const copied = await copyManagedSkill(project.path, getPath(c), input.name);
    await recordWorkspaceActivity(contextHome, "skill-imported", project, [basename(copied.path)]);
    return c.json(copied, 201);
  });
  app.post("/api/projects/skills", bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const project = await selectedProject(c);
    const input = await c.req.json().catch(() => null);
    if (typeof input?.source !== "string" || typeof input.name !== "string" || typeof input.description !== "string")
      throw new ContextStoreError(400, "Provide a source, skill name, and description.");
    return c.json(await createProjectSkill(project, input.source, input.name, input.description), 201);
  });
  app.get("/api/projects/skill", async (c) =>
    c.json(await readManagedSkill(await selectedProject(c), getPath(c), c.req.query("file"))),
  );
  for (const method of ["post", "put"] as const) {
    app[method]("/api/projects/skill", bodyLimit({ maxSize: 3 * 1024 * 1024 }), async (c) => {
      const project = await selectedProject(c);
      const input = await c.req.json().catch(() => null);
      if (typeof input?.text !== "string" || (method === "put" && typeof input.approval !== "string"))
        throw new ContextStoreError(400, "Provide the Markdown and approve the preview before saving.");
      const result = await updateSkillDocument(project, getPath(c), input.text, c.req.header("If-Match"), method === "put" ? input.approval : undefined, c.req.query("file"));
      return c.json(result);
    });
    app[method]("/api/projects/skill/package", bodyLimit({ maxSize: 8192 }), async (c) => {
      const project = await selectedProject(c);
      const input = await c.req.json().catch(() => null);
      if ((input?.operation !== "rename" && input?.operation !== "trash") ||
        (input.operation === "rename" && typeof input.name !== "string") || (method === "put" && typeof input.token !== "string"))
        throw new ContextStoreError(400, "Choose and review a package operation.");
      return c.json(await changeSkillPackage(project, getPath(c), input.operation, input.name, method === "put" ? input.token : undefined));
    });
    app[method]("/api/projects/skill/resource", bodyLimit({ maxSize: 8192 }), async (c) => {
      const project = await selectedProject(c);
      const input = await c.req.json().catch(() => null);
      if (
        !["file", "folder", "move", "remove", "copy"].includes(input?.operation) ||
        (input.operation !== "folder" && input.operation !== "file" && typeof input.from !== "string") ||
        (input.operation !== "remove" && typeof input.to !== "string") ||
        (method === "put" && typeof input.token !== "string")
      ) throw new ContextStoreError(400, "Choose and review a resource operation.");
      return c.json(await changeProjectSkillFolder(
        project, getPath(c), input.operation, input.from, input.to,
        method === "put" ? input.token : undefined,
      ));
    });
  }
  app.put(
    "/api/projects/skill/activation",
    bodyLimit({ maxSize: 4096 }),
    async (c) => {
      const project = await selectedRecord(c);
      const input = await c.req.json().catch(() => null);
      if (typeof input?.enabled !== "boolean")
        throw new ContextStoreError(
          400,
          "Choose whether to activate this skill.",
        );
      const changed = await changeManagedSkillActivation(
        project.path,
        getPath(c),
        input.enabled,
        (name, before) =>
          settings.putRaw(
            project.path,
            false,
            setSkillActivation(before, name, input.enabled),
            before,
          ),
      );
      if (changed)
        await recordWorkspaceActivity(
          contextHome,
          input.enabled ? "skill-activated" : "skill-deactivated",
          project,
          [changed],
        );
      return c.json({ active: input.enabled });
    },
  );
  app.post(
    "/api/projects/skill-sources/preview",
    bodyLimit({ maxSize: 128 * 1024 }),
    async (c) => {
      const project = await selectedRecord(c);
      return c.json(
        await previewProjectSkills(
          project.path,
          await c.req.json().catch(() => null),
        ),
      );
    },
  );
  app.put(
    "/api/projects/skill-sources",
    bodyLimit({ maxSize: 128 * 1024 }),
    async (c) => {
      const project = await selectedRecord(c);
      const token = c.req.header("If-Match");
      if (!token)
        return c.json({ error: "Approve a skill preview first." }, 400);
      const result = await applyProjectSkills(
        project.path,
        await c.req.json().catch(() => null),
        token,
      );
      await recordWorkspaceActivity(
        contextHome,
        "skill-imported",
        project,
        result.copies.map((copy) => basename(copy.destination)),
      );
      return c.json(result);
    },
  );

  app.post("/api/projects/archive", bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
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
    const mode = "mode" in input ? input.mode : undefined;
    if (mode !== undefined && mode !== "context" && mode !== "skills" && mode !== "both")
      return c.json({ error: "Choose context, skills, or both." }, 400);
    const { zip, skippedSecrets, skippedSkillPackages } = await createProjectArchive(project, {
      mode,
      exclude: [contextHome, ...(await registeredProjects(contextHome))],
      includePrivate: input.includePrivate,
      skillPaths: mode === "skills" && "skillPaths" in input ? input.skillPaths : undefined,
    });
    return new Response(Uint8Array.from(zip), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${projectArchiveName(project)}"`,
        "X-Contextant-Skipped-Secrets": String(skippedSecrets),
        "X-Contextant-Skipped-Skills": String(skippedSkillPackages),
      },
    });
  });
  app.get("/api/contexts", async (c) =>
    c.json(await (await getStore(c)).list()),
  );
  app.post("/api/contexts", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "Use application/json." }, 415);
    const data = await c.req.json().catch(() => null);
    if (typeof data?.id !== "string" || (data.folder !== undefined && typeof data.folder !== "string"))
      return c.json({ error: "Document name required." }, 400);
    const { project, store } = await contextTarget(c);
    const path = await store.create(data.id, data.folder);
    await recordWorkspaceActivity(contextHome, "context-created", project, [basename(path)]);
    return c.json({ path }, 201);
  });
  app.post("/api/context-folders", bodyLimit({ maxSize: 8192 }), async (c) => {
    if (c.req.header("content-type")?.split(";")[0] !== "application/json")
      return c.json({ error: "Use application/json." }, 415);
    const data = await c.req.json().catch(() => null);
    if (typeof data?.name !== "string" || (data.folder !== undefined && typeof data.folder !== "string"))
      return c.json({ error: "Folder name required." }, 400);
    const path = await (await getStore(c)).createFolder(data.name, data.folder);
    return c.json({ path }, 201);
  });
  for (const method of ["post", "put"] as const) {
    app[method]("/api/context/move", bodyLimit({ maxSize: 8192 }), async (c) => {
      const input = await c.req.json().catch(() => null);
      if ((input?.kind !== "document" && input?.kind !== "folder") ||
          typeof input.folder !== "string" ||
          (method === "put" && typeof input.token !== "string"))
        throw new ContextStoreError(400, "Choose and review a Context destination.");
      const { project, store } = await contextTarget(c);
      const result = await store.moveItem(
        getPath(c), input.folder, input.kind, method === "put" ? input.token : undefined,
      );
      if (method === "put" && input.kind === "document")
        await recordWorkspaceActivity(contextHome, "context-updated", project, [basename(result.path)]);
      return c.json(result);
    });
  }
  app.post("/api/context/duplicate", async (c) => {
    const { project, store } = await contextTarget(c);
    const path = await store.duplicate(getPath(c));
    await recordWorkspaceActivity(contextHome, "context-created", project, [
      basename(path),
    ]);
    return c.json({ path }, 201);
  });
  app.get("/api/context", async (c) => {
    const { body, revision, metadata } = await (
      await getStore(c)
    ).read(getPath(c));
    c.header("ETag", revision);
    return c.json({ body, revision, metadata });
  });

  app.delete("/api/context", async (c) => {
    const { project, store } = await contextTarget(c);
    const path = getPath(c);
    const trashPath = await store.moveToTrash(path, "document");
    await recordWorkspaceActivity(contextHome, "context-deleted", project, [
      basename(path),
    ]);
    return c.json({ trashPath });
  });
  app.delete("/api/context-folders", async (c) => {
    const store = await getStore(c);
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
      const { project, store } = await contextTarget(c);
      const before = getPath(c);
      const path = await store.renameItem(before, data.name, kind);
      if (kind === "document" && before !== path)
        await recordWorkspaceActivity(contextHome, "context-updated", project, [basename(path)]);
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
      const current = await (await getStore(c)).readVersion(path, revision);
      return c.json({ diff: preview(current.body, data.body) });
    }
    const savedRevision = await recordContextWrite(c, path, revision, data.body);
    c.header("ETag", savedRevision);
    return c.json({ revision: savedRevision });
  });

  const serveUi = serveStatic({ root: uiRoot, path: "index.html" });
  app.get("/", serveUi);
  app.use("/assets/*", serveStatic({ root: uiRoot }));
  app.get("*", (c, next) => {
    if (
      /^\/(?:api|assets)(?:\/|$)/.test(c.req.path) ||
      !c.req.header("accept")?.includes("text/html")
    )
      return next();
    return serveUi(c, next);
  });
  return app;
}
