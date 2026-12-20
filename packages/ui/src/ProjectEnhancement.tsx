import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EnhanceDocument } from "./EnhanceDocument";
import { InlineError } from "./WorkspaceDialogs";
import { EmptyPanel, LoadingPanel } from "./WorkspacePages";
import type { ContextSource } from "./context-api";
import { api, useResource, type ContextFilesData } from "./workspace";

export function ProjectEnhancement({
  projectId,
  refresh,
  onSaved,
}: {
  projectId: string;
  refresh: number;
  onSaved: () => void;
}) {
  const files = useResource<ContextFilesData>(
    api("contexts", projectId),
    refresh,
    true,
  );
  const [queue, setQueue] = useState<{
    paths: string[];
    index: number;
    saved: number;
  }>();
  const path = queue?.paths[queue.index];
  const source = useResource<ContextSource>(
    path ? api("context", projectId, { path }) : undefined,
    refresh,
  );

  function advance(saved: boolean) {
    setQueue(
      (current) =>
        current && {
          ...current,
          index: current.index + 1,
          saved: current.saved + Number(saved),
        },
    );
  }

  if (queue && path) {
    return (
      <section
        aria-label="Project enhancement progress"
        className="flex flex-col gap-3"
      >
        <div>
          <p className="text-sm text-muted-foreground" role="status">
            Document {queue.index + 1} of {queue.paths.length}
          </p>
          <h2 className="break-all font-medium">{path}</h2>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {source.error ? (
            <>
              <InlineError>{source.error}</InlineError>
              <Button variant="ghost" onClick={() => advance(false)}>
                Skip document
              </Button>
            </>
          ) : source.data ? (
            <EnhanceDocument
              key={path + ":" + source.data.revision}
              projectId={projectId}
              path={path}
              revision={source.data.revision}
              onSaved={() => {
                advance(true);
                onSaved();
              }}
              onSkip={() => advance(false)}
            />
          ) : (
            <LoadingPanel label="Loading document" />
          )}
        </div>
      </section>
    );
  }
  if (queue) {
    return (
      <EmptyPanel
        title="Project enhancement complete"
        action={
          <Button variant="outline" onClick={() => setQueue(undefined)}>
            Back to documents
          </Button>
        }
      >
        {queue.saved} saved, {queue.paths.length - queue.saved} skipped.
      </EmptyPanel>
    );
  }
  if (files.error) return <InlineError>{files.error}</InlineError>;
  if (!files.data) return <LoadingPanel label="Loading context files" />;
  if (!files.data.files.length)
    return (
      <EmptyPanel title="No Context documents to enhance">
        Create a Markdown document from the Context sidebar.
      </EmptyPanel>
    );

  const paths = [...files.data.files].sort(
    (a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b),
  );
  return (
    <section
      aria-label="Project Context documents"
      className="flex flex-col items-start gap-3"
    >
      <p className="text-sm text-muted-foreground">
        Review and approve each document before sending it to your AI provider.
        You can skip any document.
      </p>
      <ul className="max-h-64 w-full divide-y overflow-auto rounded-lg border">
        {paths.map((file) => (
          <li key={file} className="break-all px-3 py-2 font-mono text-xs">
            {file}
          </li>
        ))}
      </ul>
      <Button onClick={() => setQueue({ paths, index: 0, saved: 0 })}>
        Review project documents
      </Button>
    </section>
  );
}
