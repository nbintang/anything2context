import { useEffect, useState } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { ContextEditor } from "./ContextEditor";
import { Management } from "./Management";
import { contextRequest } from "./context-api";

export default function App() {
  const [files, setFiles] = useState<string[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [contextDirty, setDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const dirty = contextDirty || settingsDirty;
  const [refresh, setRefresh] = useState(0);
  const [projects, setProjects] = useState<string[]>([]);
  const [project, setProject] = useState("");
  const [registerPath, setRegisterPath] = useState("");
  const [inspection, setInspection] = useState("");
  useEffect(() => {
    contextRequest<{ projects: string[] }>("/api/projects")
      .then((data) => setProjects(data.projects))
      .catch((error: Error) => setError(error.message));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    contextRequest<{ files: string[] }>(
      `/api/contexts?${new URLSearchParams(project ? { project } : {})}`,
      {
        signal: controller.signal,
      },
    )
      .then(({ files }) => {
        if (controller.signal.aborted) return;
        setFiles(files);
        setSelected((current) => {
          if (current && files.includes(current)) return current;
          return files.includes("context.md") ? "context.md" : files[0];
        });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [refresh, project]);

  useEffect(() => {
    if (!dirty) return;
    const preventClose = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", preventClose);
    return () => window.removeEventListener("beforeunload", preventClose);
  }, [dirty]);

  function refreshFiles() {
    if (dirty) return;
    setError("");
    setRefresh((count) => count + 1);
  }

  return (
    <SidebarProvider>
      <AppSidebar
        files={files}
        selected={selected}
        dirty={dirty}
        error={error}
        onSelect={setSelected}
        onRefresh={refreshFiles}
      />
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4 sm:px-7">
          <SidebarTrigger aria-label="Buka atau tutup sidebar" />
          <span className="font-mono text-xs text-muted-foreground">
            {project || "Global Context"}
          </span>
        </header>
        <div className="mx-auto w-full min-w-0 max-w-5xl px-4 py-6 sm:px-7">
          <section className="mb-5 space-y-3" aria-label="Scope konteks">
            <label>
              Scope{" "}
              <select
                aria-label="Scope konteks"
                disabled={dirty}
                value={project}
                onChange={(event) => {
                  setProject(event.target.value);
                  setSelected(undefined);
                  setFiles(undefined);
                  setInspection("");
                }}
              >
                <option value="">Global Context</option>
                {projects.map((path) => (
                  <option key={path} value={path}>
                    {path}
                  </option>
                ))}
              </select>
            </label>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                try {
                  const data = await contextRequest<{ projects: string[] }>(
                    "/api/projects",
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ path: registerPath }),
                    },
                  );
                  setProjects(data.projects);
                  setRegisterPath("");
                } catch (error) {
                  setError(
                    error instanceof Error ? error.message : String(error),
                  );
                }
              }}
            >
              <label>
                Daftarkan proyek{" "}
                <input
                  aria-label="Path proyek"
                  value={registerPath}
                  onChange={(event) => setRegisterPath(event.target.value)}
                />
              </label>
              <Button type="submit" disabled={dirty || !registerPath}>
                Daftarkan
              </Button>
            </form>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  setInspection(
                    JSON.stringify(
                      await contextRequest(
                        `/api/resolved?${new URLSearchParams(project ? { project } : {})}`,
                      ),
                      null,
                      2,
                    ),
                  );
                } catch (error) {
                  setError(
                    error instanceof Error ? error.message : String(error),
                  );
                }
              }}
            >
              Lihat resolusi, sumber, dan skills
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  setInspection(
                    JSON.stringify(
                      await contextRequest(
                        `/api/settings?${new URLSearchParams(project ? { project } : {})}`,
                      ),
                      null,
                      2,
                    ),
                  );
                } catch (error) {
                  setError(
                    error instanceof Error ? error.message : String(error),
                  );
                }
              }}
            >
              Lihat konfigurasi agent dan aplikasi
            </Button>
            {inspection && (
              <pre
                className="max-h-96 overflow-auto whitespace-pre-wrap text-xs"
                aria-label="Inspeksi konteks"
              >
                {inspection}
              </pre>
            )}
          </section>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
              <Button variant="outline" onClick={refreshFiles}>
                Coba lagi
              </Button>
            </Alert>
          )}
          {files?.length === 0 && (
            <section className="rounded-xl border bg-card p-6 sm:p-9">
              <h1 className="mb-2 text-2xl font-semibold tracking-tight">
                Belum ada konteks
              </h1>
              <p className="mb-4 text-muted-foreground">
                Jalankan <code>contextant setup</code> untuk global atau{" "}
                <code>contextant init</code> untuk proyek, lalu muat ulang
                daftar.
              </p>
              <Button variant="outline" onClick={refreshFiles}>
                Muat ulang daftar
              </Button>
            </section>
          )}
          <Management
            key={project}
            project={project}
            disabled={contextDirty}
            onDirtyChange={setSettingsDirty}
          />
          {selected && (
            <ContextEditor
              key={`${project}:${selected}`}
              path={selected}
              project={project || undefined}
              onDirtyChange={setDirty}
            />
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
