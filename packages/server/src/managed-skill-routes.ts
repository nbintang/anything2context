import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  ContextStoreError,
  agentSourceLibrary,
  applyManagedImport,
  archiveSkillCandidates,
  changeMySkill,
  createMySkill,
  discoverRegistry,
  editMySkill,
  exportManagedSkills,
  folderSkillCandidates,
  githubSkillCandidates,
  inventoryManagedSkills,
  inventoryConfiguredSkills,
  previewConfiguredSkill,
  manageProjectSkills,
  projectRecords,
  listMySkillTrash,
  maxProjectImportBytes,
  organizeMySkill,
  previewManagedImport,
  readMySkill,
  registryPackagePreview,
  restoreMySkill,
  type ImportDecision,
  type ManagedOrganization,
  type SkillCandidate,
} from "@anything2context/storage";

function bad(message = "Invalid managed skills request."): never {
  throw new ContextStoreError(400, message);
}

function organization(value: unknown): ManagedOrganization {
  if (value === undefined) return {};
  if (!value || typeof value !== "object") bad();
  const { category, tags, favorite } = value as Record<string, unknown>;
  if (
    (category !== undefined &&
      (typeof category !== "string" || category.length > 80)) ||
    (tags !== undefined &&
      (!Array.isArray(tags) ||
        tags.length > 30 ||
        tags.some((tag) => typeof tag !== "string" || tag.length > 80))) ||
    (favorite !== undefined && typeof favorite !== "boolean")
  )
    bad("Invalid category, tags, or favorite.");
  return {
    ...(typeof category === "string" && { category: category.trim() }),
    ...(Array.isArray(tags) && {
      tags: [...new Set(tags.map((tag: string) => tag.trim()).filter(Boolean))],
    }),
    ...(typeof favorite === "boolean" && { favorite }),
  };
}

export function managedSkillRoutes(home: string) {
  const api = new Hono();
  const agentSources = agentSourceLibrary(home);
  const registry = discoverRegistry(home);
  const registryPackage = registryPackagePreview(registry);
  const validation = new Map();
  const inventories = new Map<string, Map<string, { id: string }>>();
  const jsonLimit = bodyLimit({ maxSize: 3 * 1024 * 1024 });
  let current:
    | {
        id: string;
        expires: number;
        candidates: SkillCandidate[];
        folder?: string;
        selection?: { ids: string[]; projectId?: string };
      }
    | undefined;
  let importBusy = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let activeScan:
    { key: string; result: ReturnType<typeof agentSources.scan> } | undefined;

  function discard() {
    clearTimeout(expiry);
    current = undefined;
  }

  api.get("/discover", async (c) => {
    const { status, search } = await registry.open();
    const inventory = search
      ? await inventoryManagedSkills(home, validation).catch(() => undefined)
      : undefined;
    return c.json({ status, results: search?.browse(c.req.query(), inventory) });
  });
  api.get("/discover/status", async (c) => c.json((await registry.open()).status));
  api.post("/discover/sync", async (c) => {
    await registry.sync();
    return c.json(registry.status());
  });
  api.get("/discover/package", async (c) => {
    const { id, commit, file = "SKILL.md" } = c.req.query();
    if (!id || !commit || file.length > 512) bad("Invalid catalog package reference.");
    return c.json(await registryPackage.preview({ id, commit }, file));
  });

  function indexInventory<
    T extends { id: string; issues?: unknown; diagnostics?: unknown },
  >(rows: T[]) {
    const snapshot = randomUUID();
    inventories.set(snapshot, new Map(rows.map((row) => [row.id, row])));
    if (inventories.size > 24)
      inventories.delete(inventories.keys().next().value!);
    return rows.map(
      ({ issues: _issues, diagnostics: _diagnostics, ...row }) => ({
        ...row,
        snapshot,
      }),
    );
  }

  api.post("/inventory-page", jsonLimit, async (c) => {
    const input: unknown = await c.req.json().catch(() => null);
    if (!Array.isArray(input) || input.length === 0 || input.length > 24)
      bad("Choose up to 24 skill entries.");
    const rows = input.map(
      (entry: { id?: unknown; snapshot?: unknown } | null) => {
        if (typeof entry?.snapshot !== "string" || typeof entry.id !== "string")
          bad("Invalid skill entry.");
        const row = inventories.get(entry.snapshot)?.get(entry.id);
        if (!row)
          throw new ContextStoreError(
            412,
            "The skill inventory expired. Refresh the inventory.",
          );
        return row;
      },
    );
    return c.json(rows);
  });

  api.get("/", async (c) => {
    const rows = await inventoryManagedSkills(home, validation);
    return c.json(
      c.req.query("view") === "index" ? indexInventory(rows) : rows,
    );
  });
  async function projectInventory(id?: string) {
    const rows = [];
    const unavailable = [];
    const projectPackages: string[] = [];
    const project = id
      ? (await projectRecords(home)).find((record) => record.id === id)
      : undefined;
    if (id && !project) throw new ContextStoreError(404, "Unknown project.");
    if (project) {
      if (!project.available) {
        unavailable.push(project.name);
      } else
        try {
          const { skills, invalid } = await manageProjectSkills(project.path);
          const identity = (path: string, source: string) => ({
            id: "project:" + project.id + ":" + path,
            projectId: project.id,
            projectName: project.name,
            projectPath: path,
            origin: { type: "project", source, path },
          });
          for (const skill of skills) {
            projectPackages.push(join(project.path, skill.path));
            rows.push({
              ...identity(skill.path, skill.source),
              name: skill.name,
              description: skill.description,
              tags: skill.tags,
              status: skill.issues.length ? "invalid" : "valid",
              issues: skill.issues.map((message) => ({ message })),
              fileCount: skill.files.length,
              version: skill.version,
              modified:
                skill.modified === undefined
                  ? undefined
                  : new Date(skill.modified).toISOString(),
            });
          }
          for (const skill of invalid) {
            projectPackages.push(join(project.path, skill.path));
            rows.push({
              ...identity(skill.path, skill.source),
              name: skill.path.split("/").at(-1),
              status: "invalid",
              issues: [{ message: skill.error }],
            });
          }
        } catch {
          unavailable.push(project.name);
        }
    }
    return { rows, unavailable, projectPackages };
  }
  async function selectedProjectPaths(id?: string) {
    const { unavailable, projectPackages } = await projectInventory(id);
    if (unavailable.length)
      throw new ContextStoreError(
        422,
        "The active project inventory is unavailable.",
      );
    return projectPackages;
  }
  api.get("/project-inventory", async (c) => {
    const { rows, unavailable, projectPackages } = await projectInventory(
      c.req.query("projectId"),
    );
    let configuredError: string | undefined;
    const configured = await inventoryConfiguredSkills(
      home,
      projectPackages,
    ).catch(() => {
      configuredError = "Could not read the configured global skills source.";
      return [];
    });
    const results = [...rows, ...configured];
    return c.json({
      rows: c.req.query("view") === "index" ? indexInventory(results) : results,
      unavailable,
      configuredError,
    });
  });
  api.post("/agent-sources/scan", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      (input.sourceId !== undefined && typeof input.sourceId !== "string")
    )
      bad();
    const projectId = c.req.query("projectId");
    const send = (data: Awaited<ReturnType<typeof agentSources.scan>>) =>
      c.json(
        c.req.query("view") === "index"
          ? { ...data, packages: indexInventory(data.packages) }
          : data,
      );
    const key = JSON.stringify([projectId, input.sourceId]);
    if (activeScan?.key === key) return send(await activeScan.result);
    if (activeScan)
      throw new ContextStoreError(
        412,
        "A source scan is running. Try again shortly.",
      );
    const result = projectInventory(projectId).then(
      async ({ projectPackages, unavailable }) => {
        const data = await agentSources.scan(
          projectPackages,
          input.sourceId,
          !!unavailable.length,
        );
        if (unavailable.length)
          data.diagnostics.push(
            "The active project inventory could not be checked.",
          );
        return data;
      },
    );
    activeScan = { key, result };
    try {
      return send(await result);
    } finally {
      activeScan = undefined;
    }
  });
  api.post("/agent-sources/configuration", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      typeof input !== "object" ||
      (input.id !== undefined && typeof input.id !== "string") ||
      (input.remove !== undefined && typeof input.remove !== "boolean") ||
      (input.enabled !== undefined && typeof input.enabled !== "boolean")
    )
      bad();
    await agentSources.change(input);
    return c.json({ saved: true });
  });
  api.get("/agent-sources/package", async (c) =>
    c.json(
      await agentSources.preview(
        c.req.query("id") ?? "",
        c.req.query("file") ?? "SKILL.md",
      ),
    ),
  );
  api.get("/configured-preview", async (c) =>
    c.json(await previewConfiguredSkill(home, c.req.query("id") ?? "")),
  );
  api.get("/trash", async (c) => c.json(await listMySkillTrash(home)));
  api.get("/package", async (c) =>
    c.json(
      await readMySkill(home, c.req.query("name") ?? "", c.req.query("file")),
    ),
  );
  api.post("/", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      typeof input?.name !== "string" ||
      typeof input.description !== "string"
    )
      bad();
    return c.json(
      await createMySkill(
        home,
        input.name,
        input.description,
        organization(input.organization),
      ),
      201,
    );
  });
  api.put("/organization", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (typeof input?.name !== "string") bad();
    return c.json(
      await organizeMySkill(home, input.name, organization(input.organization)),
    );
  });
  api.post("/validate", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !Array.isArray(input?.names) ||
      input.names.length > 5000 ||
      input.names.some((name: unknown) => typeof name !== "string")
    )
      bad();
    const rows = await inventoryManagedSkills(home, validation);
    const results = [];
    for (const name of new Set<string>(input.names)) {
      const row = rows.find((item) => item.name === name);
      try {
        if (!row || !("fingerprint" in row))
          throw new ContextStoreError(
            422,
            row?.issues[0]?.message ?? "Package is missing.",
          );
        const data = await readMySkill(home, name);
        validation.set(name, {
          fingerprint: row.fingerprint,
          validation: {
            ...data.validation,
            skill: data.validation.skill && {
              ...data.validation.skill,
              body: "",
            },
          },
        });
        results.push({ name, status: data.validation.status });
      } catch (error) {
        results.push({
          name,
          status: "failed",
          error: (error as Error).message,
        });
      }
    }
    return c.json(results);
  });
  for (const method of ["post", "put"] as const) {
    api[method]("/package", jsonLimit, async (c) => {
      const input = await c.req.json().catch(() => null);
      if (
        typeof input?.text !== "string" ||
        (method === "put" && !input.approval) ||
        (method === "put" && typeof input.approval !== "string")
      )
        bad();
      return c.json(
        await editMySkill(
          home,
          c.req.query("name") ?? "",
          c.req.query("file") ?? "SKILL.md",
          input.text,
          c.req.header("If-Match"),
          method === "put" ? input.approval : undefined,
        ),
      );
    });
    api[method]("/action", jsonLimit, async (c) => {
      const input = await c.req.json().catch(() => null);
      if (
        typeof input?.name !== "string" ||
        ![
          "rename",
          "duplicate",
          "trash",
          "file",
          "folder",
          "move",
          "remove",
          "copy",
          "restore",
        ].includes(input.operation) ||
        (input.from !== undefined && typeof input.from !== "string") ||
        (input.to !== undefined && typeof input.to !== "string") ||
        (method === "put" && (typeof input.token !== "string" || !input.token))
      )
        bad();
      const token = method === "put" ? input.token : undefined;
      return c.json(
        input.operation === "restore"
          ? await restoreMySkill(home, input.name, token)
          : await changeMySkill(
              home,
              input.name,
              input.operation,
              input.from,
              input.to,
              token,
            ),
      );
    });
  }
  api.post("/export", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      !input ||
      (input.names !== undefined &&
        (!Array.isArray(input.names) ||
          input.names.length > 5000 ||
          input.names.some((name: unknown) => typeof name !== "string")))
    )
      bad();
    const { zip, omitted } = await exportManagedSkills(
      home,
      input.names,
      input.includeProvenance === true,
    );
    c.header("Content-Type", "application/zip");
    c.header(
      "Content-Disposition",
      'attachment; filename="anything2context-skills.zip"',
    );
    c.header("X-Contextant-Omitted", String(omitted.length));
    return c.body(new Uint8Array(zip));
  });
  api.post(
    "/import",
    bodyLimit({ maxSize: maxProjectImportBytes }),
    async (c) => {
      if (importBusy)
        throw new ContextStoreError(
          412,
          "Wait for the current import operation.",
        );
      importBusy = true;
      discard();
      try {
        let folder: string | undefined;
        let selection: NonNullable<typeof current>["selection"];
        let candidates: SkillCandidate[];
        let fromRegistry = false;
        if (c.req.header("content-type") === "application/zip") {
          candidates = archiveSkillCandidates(
            new Uint8Array(await c.req.arrayBuffer()),
          );
        } else {
          const input = await c.req.json().catch(() => null);
          if (
            input?.type === "agent-sources" &&
            Array.isArray(input.ids) &&
            input.ids.every((id: unknown) => typeof id === "string") &&
            (input.projectId === undefined ||
              typeof input.projectId === "string")
          ) {
            selection = { ids: input.ids, projectId: input.projectId };
            candidates = await agentSources.candidates(
              input.ids,
              await selectedProjectPaths(input.projectId),
            );
          } else if (input?.type === "registry") {
            if (typeof input.id !== "string" || typeof input.commit !== "string")
              bad("Invalid catalog package reference.");
            fromRegistry = true;
            candidates = [await registryPackage.take({ id: input.id, commit: input.commit })];
          } else if (
            input?.type === "folder" &&
            typeof input.path === "string"
          ) {
            folder = input.path;
            candidates = await folderSkillCandidates(input.path);
          } else {
            if (
              input?.type !== "github" ||
              typeof input.url !== "string" ||
              (input.kind !== undefined &&
                !["branch", "tag", "commit"].includes(input.kind)) ||
              (input.ref !== undefined && typeof input.ref !== "string") ||
              (input.directory !== undefined &&
                typeof input.directory !== "string")
            )
              bad();
            candidates = await githubSkillCandidates(input);
          }
        }
        const preview = await previewManagedImport(home, candidates);
        const id = randomUUID();
        current = {
          id,
          expires: Date.now() + 10 * 60_000,
          candidates: selection ? [] : candidates,
          folder,
          selection,
        };
        expiry = setTimeout(discard, 10 * 60_000);
        expiry.unref();
        if (fromRegistry) {
          const rows = preview.rows.map(({ validation, ...row }) => ({
            ...row, validation: { status: validation.status, issues: validation.issues },
          }));
          return c.json({ rows, token: preview.token, id });
        }
        return c.json({ ...preview, id });
      } finally {
        importBusy = false;
      }
    },
  );
  api.delete("/import", (c) => {
    if (current?.id === c.req.query("id")) discard();
    return c.json({ discarded: true });
  });
  api.put("/import", jsonLimit, async (c) => {
    const input = await c.req.json().catch(() => null);
    if (
      typeof input?.id !== "string" ||
      typeof input.token !== "string" ||
      !Array.isArray(input.decisions) ||
      input.decisions.length > 5000 ||
      input.decisions.some(
        (decision: ImportDecision) =>
          !decision ||
          typeof decision.id !== "string" ||
          !["skip", "import", "overwrite", "duplicate"].includes(
            decision.action,
          ) ||
          (decision.name !== undefined && typeof decision.name !== "string"),
      )
    )
      bad();
    if (
      importBusy ||
      !current ||
      current.id !== input.id ||
      current.expires <= Date.now()
    )
      throw new ContextStoreError(
        412,
        "Import preview expired. Review the packages again.",
      );
    const session = current;
    discard();
    importBusy = true;
    try {
      const candidates = session.selection
        ? await agentSources.candidates(
            session.selection.ids,
            await selectedProjectPaths(session.selection.projectId),
          )
        : session.folder
          ? await folderSkillCandidates(session.folder)
          : session.candidates;
      return c.json(
        await applyManagedImport(
          home,
          candidates,
          input.decisions,
          input.token,
        ),
      );
    } finally {
      importBusy = false;
    }
  });
  return api;
}
