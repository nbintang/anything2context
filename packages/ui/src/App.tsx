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
import { contextRequest } from "./context-api";

export default function App() {
  const [files, setFiles] = useState<string[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    contextRequest<{ files: string[] }>("/api/contexts", {
      signal: controller.signal,
    })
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
  }, [refresh]);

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
            Workspace lokal
          </span>
        </header>
        <div className="mx-auto w-full min-w-0 max-w-5xl px-4 py-6 sm:px-7">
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
                Jalankan <code>npx contextant init</code> di direktori proyek,
                lalu muat ulang daftar.
              </p>
              <Button variant="outline" onClick={refreshFiles}>
                Muat ulang daftar
              </Button>
            </section>
          )}
          {selected && (
            <ContextEditor
              key={selected}
              path={selected}
              onDirtyChange={setDirty}
            />
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
