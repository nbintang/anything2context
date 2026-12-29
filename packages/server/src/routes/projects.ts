import { bodyLimit } from "hono/body-limit";
import { contextProfiles, parseProfile } from "@anything2context/core";
import {
  createProjectArchive,
  importProjectArchive,
  maxProjectImportBytes,
  projectArchiveName,
  registeredProjects,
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
} from "@anything2context/storage";
import { Hono } from "hono";
import {
  listProjectDirectories,
  readActiveProject,
  setActiveProject,
  resolvedContext,
  workspaceOverview,
} from "@/services/projects";
import {
  readProjectSelection,
  type ProjectRequest,
} from "@/shared/project-request";
export function registerProjects(
  app: Hono,
  contextHome: string,
  { selection }: ProjectRequest,
) {
  app.get("/api/project-directories", async (c) =>
    c.json(await listProjectDirectories(contextHome, c.req.query("path"))),
  );
  // Legacy path-based registration remains available at /api/projects.
  app.get("/api/active-project", async (c) =>
    c.json(await readActiveProject(contextHome)),
  );
  app.put("/api/active-project", bodyLimit({ maxSize: 8192 }), async (c) => {
    const data = await c.req.json().catch(() => null);
    if (
      typeof data?.project !== "string" &&
      typeof data?.projectId !== "string"
    )
      return c.json({ error: "Project required." }, 400);
    return c.json(await setActiveProject(contextHome, data));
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
  app.post(
    "/api/projects/import",
    bodyLimit({ maxSize: maxProjectImportBytes }),
    async (c) => {
      if (c.req.header("content-type")?.split(";")[0] !== "application/zip")
        return c.json({ error: "Select a Markdown ZIP archive." }, 415);
      const name = c.req.query("name");
      if (!name?.trim()) return c.json({ error: "Enter a project name." }, 400);
      const archive = new Uint8Array(await c.req.arrayBuffer());
      const mode = c.req.query("mode") ?? "context";
      if (mode !== "context" && mode !== "skills" && mode !== "both" && mode !== "instructions")
        return c.json({ error: "Choose context, skills, or both." }, 400);
      return c.json(
        await importProjectArchive(contextHome, name, archive, mode, c.req.query("includeInstructions") === "true"),
        201,
      );
    },
  );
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
  app.get("/api/resolved", async (c) =>
    c.json(await resolvedContext(contextHome, readProjectSelection(c))),
  );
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

  app.get("/api/overview", async (c) =>
    c.json(await workspaceOverview(contextHome)),
  );
  app.post(
    "/api/projects/archive",
    bodyLimit({ maxSize: 128 * 1024 }),
    async (c) => {
      if (!c.req.query("projectId"))
        return c.json({ error: "Select a registered project." }, 400);
      const project = await selection(c);
      if (!project)
        return c.json({ error: "Select a registered project." }, 400);
      const input: unknown = await c.req.json().catch(() => null);
      if (!input || typeof input !== "object" || Array.isArray(input))
        return c.json({ error: "Invalid archive options." }, 400);
      if ("includePrivate" in input)
        return c.json({ error: "Document visibility was removed. Reload the dashboard before exporting." }, 400);
      const mode = "mode" in input ? input.mode : undefined;
      if (
        mode !== undefined &&
        mode !== "context" &&
        mode !== "skills" &&
        mode !== "both" && mode !== "instructions"
      )
        return c.json({ error: "Choose context, skills, or both." }, 400);
      const { zip, skippedSecrets, skippedSkillPackages } =
        await createProjectArchive(project, {
          mode,
          home: contextHome,
          includeInstructions: "includeInstructions" in input && input.includeInstructions === true,
          exclude: [contextHome, ...(await registeredProjects(contextHome))],
          skillPaths:
            mode === "skills" && "skillPaths" in input
              ? input.skillPaths
              : undefined,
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
    },
  );
}
