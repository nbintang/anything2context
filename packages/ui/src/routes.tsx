import {
  createRootRoute,
  createRoute,
  createRouter,
  useMatches,
} from "@tanstack/react-router";
import App from "@/App";
import type { Location, Page, SettingsTab } from "@/workspace";

const paths = {
  overview: "/",
  skills: "/skills",
  templates: "/templates",
  settings: "/settings",
  ai: "/settings/ai",
  security: "/settings/security",
  backup: "/settings/backup",
  project: "/projects/$projectId",
  instructions: "/projects/$projectId/instructions",
  newInstruction: "/projects/$projectId/instructions/new",
  context: "/projects/$projectId/context",
  projectSkills: "/projects/$projectId/skills",
  projectSettings: "/projects/$projectId/settings",
  projectAi: "/projects/$projectId/settings/ai",
  legacyDownload: "/projects/$projectId/settings/download",
  legacyExport: "/projects/$projectId/settings/export",
  projectBackup: "/projects/$projectId/settings/backup",
} as const;

const root = createRootRoute({ component: App });

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    page?: Page;
    settingsTab?: SettingsTab;
  }
  interface Register {
    router: typeof router;
  }
}

function route<const TPath extends string>(
  path: TPath,
  page?: Page,
  settingsTab?: SettingsTab,
) {
  return createRoute({
    getParentRoute: () => root,
    path,
    staticData: { page, settingsTab },
    validateSearch: (search: Record<string, unknown>): { skill?: string; file?: string; preview?: boolean } => ({
      preview: page === "skills" && search.preview === true ? true : undefined,
      skill: page === "skills" && typeof search.skill === "string" && search.skill ? search.skill : undefined,
      file: (isContextPage(page) || page === "instructions" || page === "skills" && typeof search.skill === "string") && typeof search.file === "string" && search.file
        ? search.file
        : undefined,
    }),
  });
}

export const router = createRouter({
  routeTree: root.addChildren([
    route(paths.overview, "overview"),
    route(paths.skills, "skills"),
    route(paths.templates, "templates"),
    route(paths.settings, "settings"),
    route(paths.ai, "settings", "ai"),
    route(paths.security, "settings", "security"),
    route(paths.backup, "settings", "backup"),
    route(paths.project, "overview"),
    route(paths.instructions, "instructions"),
    route(paths.newInstruction, "instructions"),
    route(paths.context, "context"),
    route(paths.projectSkills, "skills"),
    route(paths.projectSettings, "settings"),
    route(paths.projectAi, "settings", "ai"),
    route(paths.legacyDownload, "settings", "backup"),
    route(paths.legacyExport, "settings", "backup"),
    route(paths.projectBackup, "settings", "backup"),
    route("$"),
  ]),
});

export function isContextPage(page?: Page): page is "context" {
  return page === "context";
}

export function useWorkspaceLocation(): Location | undefined {
  const match = useMatches().at(-1);
  const page = match?.staticData.page;
  if (!match || !page) return undefined;
  return {
    id: "projectId" in match.params ? match.params.projectId : "",
    page,
    file: "file" in match.search ? match.search.file : undefined,
    newInstruction: match.routeId === paths.newInstruction,
    skill: "skill" in match.search ? match.search.skill : undefined,
    preview: "preview" in match.search ? match.search.preview : undefined,
    settingsTab: match.staticData.settingsTab,
  };
}

export function workspaceLink({ id, page, file, skill, settingsTab, preview, newInstruction }: Location) {
  const search = {
    skill: page === "skills" ? skill : undefined,
    preview: page === "skills" && skill && preview ? true : undefined,
    file: isContextPage(page) || page === "instructions" || page === "skills" && skill ? file : undefined,
  };
  if (!id) {
    const to = page === "settings"
      ? (settingsTab === "ai" ? paths.ai : settingsTab === "security" ? paths.security : settingsTab === "backup" ? paths.backup : paths.settings)
      : page === "skills" || page === "templates"
        ? paths[page]
        : paths.overview;
    return { to, search };
  }
  const to = page === "instructions" ? (newInstruction ? paths.newInstruction : paths.instructions) : isContextPage(page)
    ? paths[page]
    : page === "settings"
      ? (settingsTab === "ai" ? paths.projectAi : settingsTab === "backup" ? paths.projectBackup : paths.projectSettings)
      : page === "skills" ? paths.projectSkills : paths.project;
  return { to, params: { projectId: id }, search };
}
