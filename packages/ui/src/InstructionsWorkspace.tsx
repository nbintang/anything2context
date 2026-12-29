import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { renderDiff } from "@anything2context/core/diff";
import { splitSkillMarkdown } from "@anything2context/core/skills";
import {
  Braces,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { NewInstructionDialog } from "@/NewInstructionDialog";
import { VisualMarkdownEditor } from "@/VisualMarkdownEditor";
import { EmptyPanel, LoadingPanel } from "@/WorkspacePages";
import { InlineError } from "@/WorkspaceDialogs";
import { downloadResourceZip } from "@/resource-download";
import { contextRequest } from "@/context-api";
import { workspaceLink } from "@/routes";
import {
  api,
  json,
  useResource,
  type DraftContinuation,
  type DraftHandle,
} from "@/workspace";

interface Instruction {
  path: string;
  agentIds: string[];
  scope: "root" | "directory";
}

interface InstructionDocument extends Instruction {
  content: string;
  revision: string;
}

interface Review {
  diff: string;
  token: string;
  changed: boolean;
  content: string;
  continuation?: DraftContinuation;
}

function details(file: Instruction) {
  const agents = file.agentIds.map((id) =>
    id === "opencode" ? "OpenCode" : id.charAt(0).toUpperCase() + id.slice(1),
  );
  return (
    agents.join(", ") +
    " · " +
    (file.scope === "root" ? "Project root" : "Directory")
  );
}

export function InstructionsWorkspace({ projectId }: { projectId: string }) {
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { data, error: inventoryError } = useResource<{
    files: Instruction[];
    gaps: string[];
    targets: string[];
  }>(api("instructions", projectId), refresh);

  async function download() {
    setExporting(true);
    setError("");
    setNotice("");
    try {
      await downloadResourceZip(
        api("projects/archive", projectId),
        json("POST", { mode: "instructions" }),
        "project-instructions.zip",
      );
      setNotice("Instructions ZIP downloaded.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label="Project instructions"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.8rem]">
          Instructions
        </h1>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={exporting || (!data && !inventoryError)}
            onClick={() => {
              setNotice("");
              setError("");
              setRefresh(refresh + 1);
            }}
          >
            <RefreshCw data-icon="inline-start" /> Detect
          </Button>
          <Button
            variant="outline"
            disabled={exporting || !data?.files.length}
            onClick={() => void download()}
          >
            <Download data-icon="inline-start" /> Export ZIP
          </Button>
          <NewInstructionDialog
            projectId={projectId}
            targets={data?.targets}
            existingPaths={data?.files.map(({ path }) => path) ?? []}
          />
        </div>
      </div>
      {(error || inventoryError) && (
        <InlineError>{error || inventoryError}</InlineError>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !inventoryError && (
        <LoadingPanel label="Loading instructions" />
      )}
      {!!data?.gaps.length && (
        <p role="status">
          Some paths were excluded or exceeded discovery limits.
        </p>
      )}
      {data &&
        (data.files.length ? (
          <ul
            className="divide-y rounded-lg border bg-card"
            aria-label="Instruction files"
          >
            {data.files.map((file) => (
              <li key={file.path}>
                <Item
                  render={
                    <Link
                      aria-label={file.path}
                      {...workspaceLink({
                        id: projectId,
                        page: "instructions",
                        file: file.path,
                      })}
                    />
                  }
                  className="flex-nowrap gap-3 px-4 py-3"
                >
                  <ItemMedia variant="icon">
                    <FileText />
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="max-w-full">
                      <span className="break-all">{file.path}</span>
                    </ItemTitle>
                    <ItemDescription>{details(file)}</ItemDescription>
                  </ItemContent>
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                </Item>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyPanel title="No instructions detected">
            Create an instruction or select Detect to scan the project again.
          </EmptyPanel>
        ))}
    </section>
  );
}

export function InstructionEditor({
  projectId,
  path,
  creating,
  onDirtyChange,
  draftHandle,
}: {
  projectId: string;
  path: string;
  creating: boolean;
  onDirtyChange: (dirty: boolean) => void;
  draftHandle: Ref<DraftHandle>;
}) {
  const navigate = useNavigate();
  const fileUrl = api("instructions", projectId, { path });
  const [refresh, setRefresh] = useState(0);
  const { data: file, error: loadError } = useResource<InstructionDocument>(
    creating ? undefined : fileUrl,
    refresh,
  );
  const [draft, setDraft] = useState<string>();
  const [editing, setEditing] = useState(creating);
  const [mode, setMode] = useState<"visual" | "markdown">("visual");
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const content = draft ?? file?.content ?? "";
  const dirty = content !== (file?.content ?? "");
  const { prefix, body } = splitSkillMarkdown(content);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useImperativeHandle(draftHandle, () => ({
    discard() {
      setDraft(undefined);
      setEditing(creating);
      setRefresh((value) => value + 1);
    },
    review: (continuation) => void submit(undefined, continuation),
  }));

  async function submit(
    approved?: Review,
    continuation = approved?.continuation,
  ) {
    if ((!file && !creating) || busy) {
      continuation?.cancelled();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const url = api("instructions/review", projectId);
      const options = json("POST", {
        path,
        content: approved?.content ?? content,
        revision: file?.revision ?? null,
        token: approved?.token,
      });
      if (approved) {
        await contextRequest(url, options);
        if (creating && !continuation) {
          toast.add({ title: "Instruction created", type: "success" });
          void navigate({
            ...workspaceLink({
              id: projectId,
              page: "instructions",
              file: path,
            }),
            replace: true,
            ignoreBlocker: true,
          });
          return;
        }
        setNotice("Instructions saved.");
      } else {
        const result = await contextRequest<Review>(url, options);
        if (result.changed) {
          setReview({ ...result, continuation });
          return;
        }
        setNotice("No changes to save.");
      }
      setDraft(undefined);
      setEditing(creating);
      setRefresh((value) => value + 1);
      continuation?.saved();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save instructions.",
      );
      continuation?.cancelled();
    } finally {
      if (approved) setReview(undefined);
      setBusy(false);
    }
  }

  async function remove() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const { recoveryId } = await contextRequest<{ recoveryId: string }>(
        fileUrl,
        {
          method: "DELETE",
          headers: { "If-Match": file.revision },
        },
      );
      toast.add({
        title: "Instruction moved to Trash",
        description: `Recovery ID: ${recoveryId}`,
        type: "success",
        timeout: 0,
        actionProps: {
          children: "Copy ID",
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(recoveryId);
              toast.add({ title: "Recovery ID copied", type: "success" });
            } catch {
              toast.add({ title: "Could not copy recovery ID", type: "error" });
            }
          },
        },
      });
      void navigate({
        ...workspaceLink({ id: projectId, page: "instructions" }),
        replace: true,
        ignoreBlocker: true,
      });
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not delete instruction.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <InlineError>{loadError}</InlineError>;
  if (!file && !creating) return <LoadingPanel label="Loading instruction" />;
  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label="Instruction details"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="break-all text-2xl font-semibold tracking-tight sm:text-[1.8rem]">
            {path}
          </h1>
          <p className="text-sm text-muted-foreground">
            {file ? details(file) : "New instruction"}
          </p>
        </div>
        <div className="ml-auto flex flex-col-reverse items-end gap-2 sm:flex-row sm:items-center">
          <span
            className="text-xs text-muted-foreground empty:hidden"
            role="status"
          >
            {dirty ? "Unsaved changes" : notice}
          </span>
          <div className="flex gap-2">
            {file && !editing && (
              <AlertDialog
                open={deleting}
                onOpenChange={(open) => {
                  if (!busy) {
                    setDeleting(open);
                    setError("");
                  }
                }}
              >
                <AlertDialogTrigger
                  render={<Button variant="outline" disabled={busy} />}
                >
                  <Trash2 data-icon="inline-start" /> Delete
                </AlertDialogTrigger>
                <AlertDialogContent className="sm:max-w-3xl">
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      Move instruction to Trash?
                    </AlertDialogTitle>
                    <AlertDialogDescription className="break-all">
                      {path} will be removed from the project.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  {error && <InlineError>{error}</InlineError>}
                  <pre
                    tabIndex={0}
                    aria-label="Markdown diff"
                    className="max-h-[55vh] overflow-auto rounded-lg border bg-muted p-4 font-mono text-xs leading-relaxed"
                  >
                    {deleting && renderDiff(file.content, "")}
                  </pre>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>
                      Cancel
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void remove()}
                    >
                      Move to Trash
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {editing ? (
              <>
                {!creating && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setDraft(undefined);
                      setEditing(false);
                      setError("");
                    }}
                  >
                    {dirty ? "Discard edits" : "Cancel editing"}
                  </Button>
                )}
                <Button
                  disabled={!dirty || busy || (creating && !content.trim())}
                  onClick={() => void submit()}
                >
                  <Save data-icon="inline-start" />{" "}
                  {creating ? "Create" : "Save"}
                </Button>
              </>
            ) : (
              <Button
                onClick={() => {
                  setNotice("");
                  setEditing(true);
                }}
              >
                <Pencil data-icon="inline-start" /> Edit
              </Button>
            )}
          </div>
        </div>
      </div>
      {error && !deleting && <InlineError>{error}</InlineError>}
      <ToggleGroup
        aria-label="Instruction editor mode"
        size="sm"
        spacing={0}
        variant="outline"
        className="self-start"
        value={[mode]}
        onValueChange={([next]) => {
          if (next === "visual" || next === "markdown") setMode(next);
        }}
      >
        <ToggleGroupItem value="visual">
          <Eye data-icon="inline-start" /> Preview
        </ToggleGroupItem>
        <ToggleGroupItem value="markdown">
          <Braces data-icon="inline-start" /> Markdown
        </ToggleGroupItem>
      </ToggleGroup>
      {mode === "markdown" ? (
        <Textarea
          aria-label="Instruction Markdown"
          className="min-h-[29rem] bg-card p-5 font-mono text-sm"
          spellCheck={false}
          readOnly={!editing || busy || !!review}
          value={content}
          onChange={(event) => setDraft(event.target.value)}
        />
      ) : (
        <VisualMarkdownEditor
          key={editing ? "edit" : "view"}
          body={body}
          prefix={prefix}
          filename={path.split("/").at(-1)}
          label="Visual editor"
          readOnly={!editing || busy || !!review}
          onChange={setDraft}
        />
      )}
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !busy) {
            review?.continuation?.cancelled();
            setReview(undefined);
          }
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {creating ? "Create instruction?" : "Save instructions?"}
            </DialogTitle>
            <DialogDescription className="break-all">{path}</DialogDescription>
          </DialogHeader>
          <pre
            tabIndex={0}
            aria-label="Markdown diff"
            className="max-h-[55vh] overflow-auto rounded-lg border bg-muted p-4 font-mono text-xs leading-relaxed"
          >
            {review?.diff}
          </pre>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy} />}>
              Cancel
            </DialogClose>
            <Button
              disabled={busy || !review}
              onClick={() => void submit(review)}
            >
              {creating ? "Create file" : "Save to disk"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
