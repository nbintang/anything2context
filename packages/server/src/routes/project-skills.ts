import {
  ContextStoreError,
  scanProjectSkills,
  previewProjectSkills,
  manageProjectSkills,
  readManagedSkill,
  previewProjectSkillFile,
  createProjectSkill,
  updateSkillDocument,
  changeSkillPackage,
  changeProjectSkillFolder,
  maxProjectImportBytes,
} from "@anything2context/storage";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ProjectRequest } from "@/shared/project-request";
import { getPath } from "@/shared/http";
import { skillFileRequest, skillFileResponse } from "@/shared/skill-file";
import type { ProjectSkillService } from "@/services/project-skills";
export function registerProjectSkills(
  app: Hono,
  { selectedRecord, selectedProject }: ProjectRequest,
  skills: ProjectSkillService,
) {
  app.get("/api/projects/skill-sources", async (c) =>
    c.json(
      await scanProjectSkills(
        await selectedProject(c),
        c.req.queries("custom"),
      ),
    ),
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
      const result = await skills.importArchive(
        project,
        new Uint8Array(await c.req.arrayBuffer()),
        review,
      );
      return c.json(result, "conflicts" in result ? 200 : 201);
    },
  );
  app.post(
    "/api/projects/skill/copy",
    bodyLimit({ maxSize: 4096 }),
    async (c) => {
      const project = await selectedRecord(c);
      const input = await c.req.json().catch(() => null);
      if (typeof input?.name !== "string")
        throw new ContextStoreError(400, "Choose a destination skill name.");
      return c.json(await skills.copy(project, getPath(c), input.name), 201);
    },
  );
  app.post(
    "/api/projects/skills",
    bodyLimit({ maxSize: 16 * 1024 }),
    async (c) => {
      const project = await selectedProject(c);
      const input = await c.req.json().catch(() => null);
      if (
        typeof input?.source !== "string" ||
        typeof input.name !== "string" ||
        typeof input.description !== "string"
      )
        throw new ContextStoreError(
          400,
          "Provide a source, skill name, and description.",
        );
      return c.json(
        await createProjectSkill(
          project,
          input.source,
          input.name,
          input.description,
        ),
        201,
      );
    },
  );
  app.get("/api/projects/skill", async (c) =>
    c.json(
      await readManagedSkill(
        await selectedProject(c),
        getPath(c),
        c.req.query("file"),
      ),
    ),
  );
  app.get("/api/projects/skill/resource", async (c) =>
    skillFileResponse(
      c,
      await previewProjectSkillFile(
        await selectedProject(c),
        getPath(c),
        skillFileRequest(c),
      ),
    ),
  );
  for (const method of ["post", "put"] as const) {
    app[method](
      "/api/projects/skill",
      bodyLimit({ maxSize: 3 * 1024 * 1024 }),
      async (c) => {
        const project = await selectedProject(c);
        const input = await c.req.json().catch(() => null);
        if (
          typeof input?.text !== "string" ||
          (method === "put" && typeof input.approval !== "string")
        )
          throw new ContextStoreError(
            400,
            "Provide the Markdown and approve the preview before saving.",
          );
        const result = await updateSkillDocument(
          project,
          getPath(c),
          input.text,
          c.req.header("If-Match"),
          method === "put" ? input.approval : undefined,
          c.req.query("file"),
        );
        return c.json(result);
      },
    );
    app[method](
      "/api/projects/skill/package",
      bodyLimit({ maxSize: 8192 }),
      async (c) => {
        const project = await selectedProject(c);
        const input = await c.req.json().catch(() => null);
        if (
          (input?.operation !== "rename" && input?.operation !== "trash") ||
          (input.operation === "rename" && typeof input.name !== "string") ||
          (method === "put" && typeof input.token !== "string")
        )
          throw new ContextStoreError(
            400,
            "Choose and review a package operation.",
          );
        return c.json(
          await changeSkillPackage(
            project,
            getPath(c),
            input.operation,
            input.name,
            method === "put" ? input.token : undefined,
          ),
        );
      },
    );
    app[method](
      "/api/projects/skill/resource",
      bodyLimit({ maxSize: 8192 }),
      async (c) => {
        const project = await selectedProject(c);
        const input = await c.req.json().catch(() => null);
        if (
          !["file", "folder", "move", "remove", "copy"].includes(
            input?.operation,
          ) ||
          (input.operation !== "folder" &&
            input.operation !== "file" &&
            typeof input.from !== "string") ||
          (input.operation !== "remove" && typeof input.to !== "string") ||
          (method === "put" && typeof input.token !== "string")
        )
          throw new ContextStoreError(
            400,
            "Choose and review a resource operation.",
          );
        return c.json(
          await changeProjectSkillFolder(
            project,
            getPath(c),
            input.operation,
            input.from,
            input.to,
            method === "put" ? input.token : undefined,
          ),
        );
      },
    );
  }
  for (const method of ["post", "put"] as const) {
    app[method](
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
        const review = await skills.activate(
          project,
          getPath(c),
          input.enabled,
          method === "put",
          c.req.header("If-Match"),
        );
        return c.json(
          method === "post" ? { review } : { active: input.enabled },
        );
      },
    );
  }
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
      return c.json(
        await skills.consolidate(
          project,
          await c.req.json().catch(() => null),
          token,
        ),
      );
    },
  );
}
