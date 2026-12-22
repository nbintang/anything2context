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
  | "enhance"
  | "resolved"
  | "skills"
  | "settings"
  | "templates";
export interface Location {
  id: string;
  page: Page;
  file?: string;
  skill?: string;
  preview?: boolean;
  settingsTab?: SettingsTab;
}
export type SettingsTab = "general" | "ai" | "backup" | "security";
export interface ContextFilesData {
  files: string[];
  folders: string[];
}
export function defaultContextFile(files: string[]) {
  return (
    files.find((file) => /^(?:context\/)?(?:context|project)\.md$/.test(file)) ??
    files[0]
  );
}

export type ProjectAction = "rename" | "relocate" | "remove";
export interface DraftHandle {
  review: (continuation: DraftContinuation) => void;
  discard: () => void;
}
export interface DraftContinuation {
  saved: () => void;
  cancelled: () => void;
}
export const pageNames: Record<Page, string> = {
  overview: "Overview",
  context: "Context Editor",
  enhance: "Enhance Project Context",
  resolved: "Resolved Context",
  skills: "Skills",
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

export function managedApi(suffix = "", query: Record<string, string> = {}) {
  return api("managed-skills" + suffix, "", query);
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
  keepDataOnRefresh = false,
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
  if (!url || result?.url !== url) return {};
  if (result.refresh === refresh) return result;
  return keepDataOnRefresh ? { data: result.data } : {};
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
