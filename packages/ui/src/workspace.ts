import { useEffect, useState } from "react";
import { contextRequest } from "./context-api";

export interface ProjectRecord {
  id: string;
  name: string;
  path: string;
  available: boolean;
}
export type Page =
  | "overview"
  | "context"
  | "resolved"
  | "export"
  | "profiles"
  | "skills"
  | "rules"
  | "integrations"
  | "settings"
  | "templates";
export interface Location {
  id: string;
  page: Page;
  file?: string;
}
export type ProjectAction = "rename" | "relocate" | "remove";
export interface DraftHandle {
  review: (saved: () => void) => void;
  discard: () => void;
}
export const agentNames: Record<string, string> = {
  "agents-md": "Codex / AGENTS.md",
  "claude-md": "Claude Code",
  cursor: "Cursor Rules",
  gemini: "Gemini CLI",
  copilot: "GitHub Copilot",
};
export const pageNames: Record<Page, string> = {
  overview: "Overview",
  context: "Context Editor",
  resolved: "Resolved Context",
  export: "Export",
  profiles: "Profiles",
  skills: "Skills",
  rules: "Rules",
  integrations: "Agent Integrations",
  settings: "Settings",
  templates: "Templates & Blocks",
};

export function api(
  route: string,
  id = "",
  query: Record<string, string> = {},
) {
  return (
    "/api/" +
    route +
    "?" +
    new URLSearchParams({ ...(id ? { projectId: id } : {}), ...query })
  );
}

export function json(method: string, body: unknown) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function useResource<T>(
  url: string | undefined,
  refresh: number,
): { data?: T; error?: string } {
  const [result, setResult] = useState<{
    url: string;
    refresh: number;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    contextRequest<T>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ url, refresh, data });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setResult({ url, refresh, error: error.message });
      });
    return () => controller.abort();
  }, [url, refresh]);
  return url && result?.url === url && result.refresh === refresh ? result : {};
}

export function preference(key: string, fallback: string) {
  try {
    return localStorage.getItem("contextant." + key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function savePreference(key: string, value: string) {
  try {
    localStorage.setItem("contextant." + key, value);
  } catch {
    /* Optional presentation preferences may be blocked by the browser. */
  }
}
