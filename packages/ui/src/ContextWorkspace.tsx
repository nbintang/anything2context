import { useState, type Ref } from "react";
import { FilePlus, Globe2, Plus, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextFiles } from "@/components/app-sidebar";
import { ContextEditor } from "./ContextEditor";
import { InlineError } from "./WorkspaceDialogs";
import { EmptyPanel, LoadingPanel, type WorkspaceData } from "./WorkspacePages";
import { api, useResource, type Location, type DraftHandle } from "./workspace";

export function ContextWorkspace({
  location,
  data,
  refresh,
  reload,
  select,
  guard,
  newDocument,
  setDirty,
  draft,
}: {
  location: Location;
  data?: WorkspaceData;
  refresh: number;
  reload: () => void;
  select: (path: string) => void;
  guard: (action: () => void) => void;
  newDocument: () => void;
  setDirty: (dirty: boolean) => void;
  draft: Ref<DraftHandle>;
}) {
  const files = useResource<{ files: string[] }>(
    api("contexts", location.id),
    refresh,
  );
  const storedFiles =
    files.data?.files.filter((file) => {
      if (location.page === "rules") return file.startsWith("rules/");
      return !/^(skills|rules|templates|blocks|cache)\//.test(file);
    }) ?? [];
  const selected = location.file
    ? storedFiles.includes(location.file)
      ? location.file
      : undefined
    : (storedFiles.find((file) =>
        /^(?:context\/)?(?:context|project|preferences)\.md$/.test(file),
      ) ?? storedFiles[0]);
  const inherited =
    location.id && location.page === "context"
      ? (data?.layers.find((layer) => layer.scope === "global")?.entries ?? [])
      : [];
  const [inheritedSource, setInheritedSource] = useState<{
    file?: string;
    source: string;
  }>();
  const inheritedEntry =
    inheritedSource && inheritedSource.file === location.file
      ? inherited.find((entry) => entry.source === inheritedSource?.source)
      : undefined;

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside
        className="flex min-w-0 flex-col gap-3 self-start rounded-lg border bg-card lg:sticky lg:top-0"
        aria-label="Context file explorer"
      >
        <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 py-2">
          <h2 className="text-sm font-semibold">
            {location.page === "rules" ? "Rule Files" : "Context Files"}
          </h2>
          <div className="flex gap-1">
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Refresh files"
              onClick={() => guard(reload)}
            >
              <RefreshCw />
            </Button>
            {location.page !== "rules" && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="New Document"
                onClick={newDocument}
              >
                <Plus />
              </Button>
            )}
          </div>
        </div>
        <nav
          aria-label="Context Files"
          className="max-h-64 overflow-auto px-2 pb-2 lg:max-h-[calc(100dvh-19rem)]"
        >
          {files.error ? (
            <InlineError>{files.error}</InlineError>
          ) : !files.data ? (
            <LoadingPanel label="Loading context files" />
          ) : storedFiles.length ? (
            <ContextFiles
              key={location.id + location.page}
              files={storedFiles}
              selected={inheritedEntry ? undefined : selected}
              onSelect={(path) =>
                guard(() => {
                  setInheritedSource(undefined);
                  select(path);
                  setDirty(false);
                })
              }
            />
          ) : (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              No {location.page === "rules" ? "rule" : "context"} files.
            </p>
          )}
        </nav>
        {inherited.length > 0 && (
          <section
            className="border-t px-2 pb-2"
            aria-label="Inherited documents"
          >
            <h3 className="px-2 py-2 text-xs font-medium text-muted-foreground">
              Inherited
            </h3>
            {inherited.map((entry) => (
              <Button
                key={entry.source}
                size="sm"
                variant={
                  inheritedEntry?.source === entry.source
                    ? "secondary"
                    : "ghost"
                }
                className="w-full justify-start"
                onClick={() =>
                  guard(() => {
                    setInheritedSource({
                      file: location.file,
                      source: entry.source,
                    });
                    setDirty(false);
                  })
                }
              >
                <Globe2 data-icon="inline-start" />
                <span className="truncate">
                  {entry.source.split(/[\\/]/).at(-1)}
                </span>
              </Button>
            ))}
          </section>
        )}
      </aside>
      <div className="min-w-0">
        {inheritedEntry ? (
          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <h2 className="font-semibold">
                {inheritedEntry.document.frontmatter.id}
              </h2>
              <Badge variant="outline">Inherited Â· read only</Badge>
            </div>
            <code className="break-all text-xs text-muted-foreground">
              {inheritedEntry.source}
            </code>
            <pre
              aria-label="Inherited Markdown"
              tabIndex={0}
              className="whitespace-pre-wrap break-words rounded-lg border bg-card p-4 text-xs"
            >
              {inheritedEntry.document.body}
            </pre>
          </section>
        ) : selected ? (
          <ContextEditor
            key={location.id + ":" + selected + ":" + refresh}
            path={selected}
            projectId={location.id}
            onDirtyChange={setDirty}
            draftHandle={draft}
          />
        ) : (
          files.data && (
            <EmptyPanel
              title={
                location.page === "rules"
                  ? "No project rules"
                  : "No context document selected"
              }
              action={
                location.page === "rules" ? undefined : (
                  <Button onClick={newDocument}>
                    <FilePlus data-icon="inline-start" />
                    New Document
                  </Button>
                )
              }
            >
              {location.page === "rules"
                ? "Contextant reads project rules from the local rules directory."
                : "Choose a document or create a private Markdown source."}
            </EmptyPanel>
          )
        )}
      </div>
    </div>
  );
}
