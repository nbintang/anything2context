import { FilePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContextEditor } from "./ContextEditor";
import { InlineError } from "./WorkspaceDialogs";
import { EmptyPanel, LoadingPanel } from "./WorkspacePages";
import {
  api,
  defaultContextFile,
  useResource,
  type Location,
  type DraftHandle,
  type ContextFilesData,
} from "./workspace";
import type { Ref } from "react";

export function ContextWorkspace({
  location,
  refresh,
  newDocument,
  openEditor,
  setDirty,
  draft,
}: {
  location: Location;
  refresh: number;
  newDocument: () => void;
  openEditor: () => void;
  setDirty: (dirty: boolean) => void;
  draft: Ref<DraftHandle>;
}) {
  const files = useResource<ContextFilesData>(
    api("contexts", location.id),
    refresh,
  );
  if (files.error) return <InlineError>{files.error}</InlineError>;
  if (!files.data) return <LoadingPanel label="Loading context files" />;

  const selected = location.file ?? defaultContextFile(files.data.files);
  if (location.file && !files.data.files.includes(location.file))
    return (
      <EmptyPanel
        title="Context document unavailable"
        action={<Button onClick={openEditor}>Open Context Editor</Button>}
      >
        The selected document is missing from this project.
      </EmptyPanel>
    );
  if (!selected)
    return (
      <EmptyPanel
        title="No context document selected"
        action={
          <Button onClick={newDocument}>
            <FilePlus data-icon="inline-start" />
            New Document
          </Button>
        }
      >
        Choose a document in the sidebar or create a private Markdown file.
      </EmptyPanel>
    );
  return (
    <ContextEditor
      key={location.id + ":" + selected + ":" + refresh}
      path={selected}
      projectId={location.id}
      onDirtyChange={setDirty}
      draftHandle={draft}
    />
  );
}
