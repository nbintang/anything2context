import { serveStatic } from "@hono/node-server/serve-static";
import {
  ContextStoreError,
  createSettingsStore,
  resolveContextHome,
  createDashboardAuthStore,
} from "@anything2context/storage";
import { Hono } from "hono";
import { configureDashboardAuth } from "@/auth/index";
import type { DashboardAccess } from "@/auth/access";
import { backupRoutes } from "@/routes/backup";
import { managedSkillRoutes } from "@/routes/managed-skills/index";
import { registerProjects } from "@/routes/projects";
import { registerAi } from "@/routes/ai";
import { registerSettings } from "@/routes/settings";
import { registerProjectSkills } from "@/routes/project-skills";
import { registerInstructions } from "@/routes/instructions";
import { registerContext } from "@/routes/context";
import { registerMediaPreview } from "@/routes/media-preview";
import { projectRequest } from "@/shared/project-request";
import { createProjectSkillService } from "@/services/project-skills";
import { createContextService } from "@/services/context";
import { createAiProviderService } from "@/services/ai-provider";
import { createEditorAiService } from "@/services/editor-ai";
export function createApp(
  contextHome: string,
  uiRoot: string,
  access: DashboardAccess = { bind: "127.0.0.1" },
  version = "development",
) {
  contextHome = resolveContextHome(contextHome);
  const projects = projectRequest(contextHome);
  const context = createContextService(contextHome);
  const settings = createSettingsStore(contextHome);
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

  registerProjects(app, contextHome, projects);
  const ai = createAiProviderService(contextHome, settings);
  registerAi(
    app,
    contextHome,
    projects,
    ai,
    createEditorAiService(contextHome, context, ai),
  );
  registerSettings(app, projects, settings);
  registerProjectSkills(
    app,
    projects,
    createProjectSkillService(contextHome, settings),
  );
  registerContext(app, projects, context);
  registerInstructions(app, contextHome, projects);
  registerMediaPreview(app);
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
