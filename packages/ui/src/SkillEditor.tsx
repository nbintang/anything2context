import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import {
  ArrowLeft,
  Ellipsis,
  File,
  FileText,
  Folder,
  Save,
} from "lucide-react";
import {
  parseSkill,
  parseSkillFrontmatter,
  setSkillProperty,
  splitSkillMarkdown,
} from "@contextant/core/skills";
import { renderDiff } from "@contextant/core/diff";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { FullEditor } from "@/components/templates/full-editor";
import { ContextRequestError, contextRequest } from "./context-api";
import {
  api,
  json,
  managedApi,
  type DraftContinuation,
  type DraftHandle,
} from "./workspace";
import { ManagedActionDialog, type ManagedOperation } from "./ManagedSkillDialogs";
import { SkillPackageDialog } from "./SkillPackageDialog";

interface SkillFile {
  name: string;
  text?: string;
  revision?: string;
  encoding?: string;
  modified?: string;
  source: string;
  absolutePath: string;
  writable: boolean;
  active: boolean;
  canActivate: boolean;
  issues: string[];
  directories: string[];
  files: string[];
  provenance?: { source: string }[];
  metadata?: { origin?: { type: string; source?: string; path?: string; commit?: string; ref?: string } };
}

export function SkillFiles({
  files,
  directories,
  current,
  open,
}: {
  files: string[];
  directories: string[];
  current: string;
  open: (path: string) => void;
}) {
  const parent = (path: string) =>
    path.slice(0, Math.max(0, path.lastIndexOf("/")));
  function tree(folder: string) {
    return (
      <ul className="flex min-w-0 flex-col gap-0.5">
        {directories
          .filter((path) => parent(path) === folder)
          .map((path) => (
            <li key={path}>
              <Collapsible defaultOpen={current.startsWith(path + "/")}>
                <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="h-auto w-full justify-start text-left whitespace-normal wrap-anywhere" />}>
                  <Folder data-icon="inline-start" aria-hidden="true" />
                  {path.split("/").at(-1)}
                </CollapsibleTrigger>
                <CollapsibleContent className="border-l pl-2">{tree(path)}</CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        {files
          .filter((path) => parent(path) === folder)
          .map((path) => {
            const Icon = /\.md$/i.test(path) ? FileText : File;
            return (
              <li key={path}>
                <Button
                  variant={path === current ? "secondary" : "ghost"}
                  size="sm"
                  className="h-auto w-full justify-start text-left"
                  aria-current={path === current ? "page" : undefined}
                  onClick={() => open(path)}
                >
                  <Icon data-icon="inline-start" />
                  <span className="break-all">{path.split("/").at(-1)}</span>
                </Button>
              </li>
            );
          })}
      </ul>
    );
  }
  return tree("");
}

type Mode = "visual" | "raw" | "preview";
const leadingBlankLines = /^(?:[ \t]*\r?\n)+/;
const trailingNewlines = /(?:\r?\n)+$/;

export function SkillEditor({
  id,
  managed = false,
  initialPreview = false,
  path,
  file = "SKILL.md",
  onDirtyChange,
  draftHandle,
  back,
  openFile,
  openSkill,
}: {
  id: string;
  managed?: boolean;
  initialPreview?: boolean;
  path: string;
  file?: string;
  onDirtyChange: (dirty: boolean) => void;
  draftHandle: Ref<DraftHandle>;
  back: () => void;
  openFile: (file: string) => void;
  openSkill: (path: string) => void;
}) {
  const detailUrl = managed ? managedApi("/package", { name: path, file }) : api("projects/skill", id, { path, file });
  const [source, setSource] = useState<SkillFile>();
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<Mode>(
    initialPreview && /\.(md|markdown)$/i.test(file) ? "preview" : file === "SKILL.md" ? "visual" : "raw",
  );
  const [visualUnsafe, setVisualUnsafe] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [external, setExternal] = useState<SkillFile>();
  const [packageAction, setPackageAction] = useState<"rename" | "trash">();
  const [resourceAction, setResourceAction] = useState<{ operation: ManagedOperation; from?: string }>();
  const [resourcePath, setResourcePath] = useState("");
  const [review, setReview] = useState<{
    token: string;
    revision: string;
    text: string;
    diff: string;
    continuation?: DraftContinuation;
  }>();
  const dirty = source?.text !== undefined && draft !== source.text;
  const writable = !initialPreview && source?.writable === true;
  const { prefix, body, header } = splitSkillMarkdown(draft);
  let metadata: Record<string, unknown> = {};
  let draftIssue: string | undefined;
  if (source?.text !== undefined && file === "SKILL.md") {
    try {
      if (header) metadata = parseSkillFrontmatter(header[2]!);
      const manifest = parseSkill(draft, "SKILL.md", "project");
      if (manifest.name !== source.name)
        draftIssue = `Name must match the folder: ${source.name}.`;
    } catch (error) {
      draftIssue = error instanceof Error ? error.message : "Invalid SKILL.md.";
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    contextRequest<SkillFile>(detailUrl, { signal: controller.signal })
      .then((document) => {
        if (controller.signal.aborted) return;
        setSource(document);
        setDraft(document.text ?? "");
      })
      .catch((failure: Error) => {
        if (!controller.signal.aborted) setError(failure.message);
      });
    return () => controller.abort();
  }, [detailUrl]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function loadDiskCopy(document: SkillFile) {
    setSource(document);
    setDraft(document.text ?? "");
    setExternal(undefined);
    setError("");
    setNotice("");
    setVisualUnsafe(false);
    setGeneration((current) => current + 1);
  }

  async function inspectDisk() {
    try {
      const latest = await contextRequest<SkillFile>(detailUrl);
      if (dirty && latest.revision !== source?.revision) setExternal(latest);
      else if (dirty)
        setNotice("The disk copy still matches your starting revision.");
      else loadDiskCopy(latest);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  async function preview(
    revision = source?.revision,
    continuation?: DraftContinuation,
  ) {
    if (!revision || !writable || busy || review || !dirty || draftIssue) {
      continuation?.cancelled();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await contextRequest<{ previous: string; token: string }>(
        detailUrl,
        {
          ...json("POST", { text: draft }),
          headers: { "Content-Type": "application/json", "If-Match": revision },
        },
      );
      setReview({
        token: result.token,
        revision,
        text: draft,
        diff: renderDiff(result.previous, draft),
        continuation,
      });
    } catch (failure) {
      setError((failure as Error).message);
      if (failure instanceof ContextRequestError && failure.status === 412)
        await inspectDisk();
      continuation?.cancelled();
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!source || !review || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await contextRequest<{ revision: string }>(detailUrl, {
        ...json("PUT", { text: review.text, approval: review.token }),
        headers: {
          "Content-Type": "application/json",
          "If-Match": review.revision,
        },
      });
      setSource({
        ...source,
        text: review.text,
        revision: result.revision,
        issues: file === "SKILL.md" ? [] : source.issues,
      });
      setExternal(undefined);
      setNotice("Saved to disk.");
      review.continuation?.saved();
    } catch (failure) {
      setError((failure as Error).message);
      if (failure instanceof ContextRequestError && failure.status === 412)
        await inspectDisk();
      review.continuation?.cancelled();
    } finally {
      setReview(undefined);
      setBusy(false);
    }
  }

  useImperativeHandle(draftHandle, () => ({
    review: (continuation) => void preview(source?.revision, continuation),
    discard: () => {
      if (source) loadDiskCopy(source);
    },
  }));

  async function changeActivation() {
    if (!source) return;
    setError("");
    try {
      const { active } = await contextRequest<{ active: boolean }>(
        api("projects/skill/activation", id, { path }),
        json("PUT", { enabled: !source.active }),
      );
      setSource({ ...source, active });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const canSave = dirty && writable && !busy && !draftIssue;
  const bodyForView = file === "SKILL.md" ? body : draft;
  return (
    <section
      aria-label="Skill editor"
      className="flex min-w-0 flex-col gap-4"
      onKeyDown={(event) => {
        if (
          !(event.ctrlKey || event.metaKey) ||
          event.key.toLowerCase() !== "s"
        )
          return;
        event.preventDefault();
        if (canSave) void preview();
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="min-w-0">
          <Button variant="ghost" size="sm" onClick={back}>
            <ArrowLeft data-icon="inline-start" /> Back to Skills
          </Button>
          <h2 className="mt-1 break-all text-xl font-semibold">
            {source?.name ?? path.split("/").at(-1)}
          </h2>
          <p className="break-all font-mono text-xs text-muted-foreground">
            {path}/{file}
          </p>
        </div>
        {source && (
          <div className="flex flex-wrap items-center gap-2">
            {dirty && <Badge variant="outline">Unsaved changes</Badge>}
            <Button disabled={!canSave} onClick={() => void preview()}>
              <Save data-icon="inline-start" /> Save Changes
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="More skill actions"
                render={<Button variant="outline" size="icon" />}
              >
                <Ellipsis />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={() => void inspectDisk()}>
                    {dirty ? "Compare with disk" : "Reload from disk"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(source.absolutePath)
                        .then(
                          () => setNotice("Absolute path copied."),
                          () => setError("Could not copy the path."),
                        )
                    }
                  >
                    Copy absolute path
                  </DropdownMenuItem>
                  {writable && file === "SKILL.md" && (
                    <>
                      <DropdownMenuItem
                        disabled={dirty}
                        onClick={() => setPackageAction("rename")}
                      >
                        Rename Skill
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={dirty}
                        variant="destructive"
                        onClick={() => setPackageAction("trash")}
                      >
                        Move Package to Trash
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-line">
            {error}
          </AlertDescription>
        </Alert>
      )}
      {external && (
        <Alert>
          <AlertDescription>
            The disk copy changed. Compare it with your draft before replacing
            either copy.
          </AlertDescription>
          <pre
            aria-label="Disk changes"
            className="max-h-40 overflow-auto whitespace-pre-wrap text-xs"
          >
            {renderDiff(external.text ?? "", draft)}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadDiskCopy(external)}
            >
              Reload from disk
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setExternal(undefined)}
            >
              Keep editing
            </Button>
            {external.writable && (
              <Button
                size="sm"
                disabled={!canSave}
                onClick={() => void preview(external.revision)}
              >
                Review overwrite
              </Button>
            )}
          </div>
        </Alert>
      )}
      {!source && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading skillâ€¦
        </p>
      )}
      {source && (
        <>
          <ResizablePanelGroup className="block! min-w-0 xl:flex!">
            <ResizablePanel
              defaultSize="18%"
              minSize="12%"
              className="mb-3 min-w-0 xl:mb-0 xl:pr-3"
            >
              <details open className="min-w-0 rounded-lg border bg-card">
                <summary className="cursor-pointer border-b px-3 py-2 text-sm font-medium">
                  Explorer
                </summary>
                <div className="flex flex-col gap-2 p-2">
                  {managed && !initialPreview && <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" disabled={dirty} onClick={() => setResourceAction({ operation: "file" })}>New File</Button>
                    <Button size="sm" variant="outline" disabled={dirty} onClick={() => setResourceAction({ operation: "folder" })}>New Folder</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void inspectDisk()}>Refresh</Button>
                  </div>}
                  <SkillFiles
                    files={source.files}
                    directories={source.directories}
                    current={file}
                    open={openFile}
                  />
                  {managed && !initialPreview && <div className="flex flex-col gap-2">
                    <label className="flex flex-col gap-1 text-xs">Manage resource
                      <select className="rounded-md border bg-background p-1" value={resourcePath} onChange={(event) => setResourcePath(event.target.value)}>
                        <option value="">Select a file or folder</option>
                        {[...source.directories, ...source.files.filter((path) => path !== "SKILL.md")].map((path) =>
                          <option key={path} value={path}>{path}</option>)}
                      </select>
                    </label>
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="outline" disabled={dirty || !resourcePath} onClick={() => setResourceAction({ operation: "move", from: resourcePath })}>Rename</Button>
                      <Button size="sm" variant="outline" disabled={dirty || !resourcePath} onClick={() => setResourceAction({ operation: "remove", from: resourcePath })}>Remove</Button>
                    </div>
                  </div>}
                </div>
              </details>
            </ResizablePanel>
            <ResizableHandle
              className="hidden xl:flex"
              aria-label="Resize skill explorer"
            />
            <ResizablePanel
              defaultSize="58%"
              minSize="38%"
              className="mb-3 min-w-0 xl:mb-0 xl:px-3"
            >
              <div className="flex min-w-0 flex-col gap-3">
                {source.text !== undefined &&
                  (file === "SKILL.md" || /\.md$/i.test(file)) && (
                    <ToggleGroup
                      aria-label="Skill editor mode"
                      value={[mode]}
                      onValueChange={([next]) => {
                        if (
                          next === "raw" ||
                          next === "preview" ||
                          next === "visual"
                        ) {
                          setVisualUnsafe(false);
                          setMode(next);
                        }
                      }}
                      size="sm"
                      spacing={1}
                      className="self-start border bg-muted p-1"
                    >
                      {file === "SKILL.md" && (
                        <ToggleGroupItem value="visual">Visual</ToggleGroupItem>
                      )}
                      <ToggleGroupItem value="raw">
                        Raw Markdown
                      </ToggleGroupItem>
                      <ToggleGroupItem value="preview">Preview</ToggleGroupItem>
                    </ToggleGroup>
                  )}
                {source.text === undefined ? (
                  <Alert>
                    <AlertDescription>
                      {file === "SKILL.md"
                        ? "The manifest is missing or cannot be read as text."
                        : "This file cannot be previewed as text."}
                    </AlertDescription>
                  </Alert>
                ) : mode === "raw" || (file === "SKILL.md" && !header) ? (
                  <Field>
                    <FieldLabel htmlFor="skill-markdown" className="sr-only">
                      Skill Markdown
                    </FieldLabel>
                    <Textarea
                      id="skill-markdown"
                      readOnly={!writable || busy || !!review}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      spellCheck={false}
                      className="min-h-[27rem] bg-card font-mono text-sm"
                    />
                  </Field>
                ) : (
                  <>
                    {visualUnsafe && (
                      <Alert>
                        <AlertDescription>
                          This Markdown cannot round-trip through the visual
                          editor. Use Raw Markdown to preserve its original
                          syntax.
                        </AlertDescription>
                      </Alert>
                    )}
                    <FullEditor
                      key={mode + generation}
                      localDocument
                      content={bodyForView}
                      contentType="markdown"
                      variant="subtle"
                      readOnly={
                        !writable ||
                        mode === "preview" ||
                        visualUnsafe ||
                        busy ||
                        !!review
                      }
                      editorProps={{
                        attributes: {
                          "aria-label": "Visual skill Markdown",
                          role: "textbox",
                          "aria-multiline": "true",
                        },
                      }}
                      onReady={(editor) => {
                        const normalize = (text: string) =>
                          text
                            .replace(leadingBlankLines, "")
                            .replace(trailingNewlines, "")
                            .replaceAll("\r\n", "\n");
                        if (
                          normalize(editor.getMarkdown()) !==
                          normalize(bodyForView)
                        ) {
                          setVisualUnsafe(true);
                          editor.setEditable(false, false);
                        }
                      }}
                      onChange={(_, editor) => {
                        if (
                          writable &&
                          mode === "visual" &&
                          editor.isEditable &&
                          !visualUnsafe
                        ) {
                          const leading =
                            leadingBlankLines.exec(body)?.[0] ?? "";
                          const trailing =
                            trailingNewlines.exec(
                              body.slice(leading.length),
                            )?.[0] ?? "";
                          const text = editor
                            .getMarkdown()
                            .replace(trailingNewlines, "");
                          setDraft(
                            prefix +
                              leading +
                              (prefix.endsWith("\r\n")
                                ? text.replaceAll("\n", "\r\n")
                                : text) +
                              trailing,
                          );
                        }
                      }}
                    />
                  </>
                )}
              </div>
            </ResizablePanel>
            <ResizableHandle
              className="hidden xl:flex"
              aria-label="Resize skill properties"
            />
            <ResizablePanel
              defaultSize="24%"
              minSize="16%"
              className="min-w-0 xl:pl-3"
            >
              <details open className="min-w-0 rounded-lg border bg-card">
                <summary className="cursor-pointer border-b px-3 py-2 text-sm font-medium">
                  Properties
                </summary>
                <div className="flex min-w-0 flex-col gap-3 p-3 text-xs">
                  {file === "SKILL.md" && (
                    <FieldGroup>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <strong>Name</strong>
                          <p className="break-all">
                            {String(metadata.name ?? source.name)}
                          </p>
                        </div>
                        {writable && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={dirty}
                            onClick={() => setPackageAction("rename")}
                          >
                            Rename
                          </Button>
                        )}
                      </div>
                      <Field>
                        <FieldLabel htmlFor="skill-description">
                          Description
                        </FieldLabel>
                        <Textarea
                          id="skill-description"
                          value={
                            typeof metadata.description === "string"
                              ? metadata.description
                              : ""
                          }
                          readOnly={!writable || !header || busy || !!review}
                          onChange={(event) => {
                            try {
                              setDraft(
                                setSkillProperty(
                                  draft,
                                  "description",
                                  event.target.value,
                                ),
                              );
                            } catch (failure) {
                              setError((failure as Error).message);
                            }
                          }}
                        />
                      </Field>
                      {managed && (["version", "license"] as const).map((property) => (
                        <Field key={property}>
                          <FieldLabel htmlFor={"skill-" + property}>{property === "version" ? "Version" : "License"}</FieldLabel>
                          <Input
                            id={"skill-" + property}
                            value={typeof metadata[property] === "string" ? metadata[property] : ""}
                            readOnly={!writable || !header || busy || !!review}
                            onChange={(event) => {
                              try { setDraft(setSkillProperty(draft, property, event.target.value)); }
                              catch (failure) { setError((failure as Error).message); }
                            }}
                          />
                        </Field>
                      ))}
                      {Object.entries(metadata)
                        .filter(
                          ([name]) => name !== "name" && name !== "description",
                        )
                        .map(([name, value]) => (
                          <div className="min-w-0 break-all" key={name}>
                            <strong>{name}</strong>
                            <p>
                              {typeof value === "string"
                                ? value
                                : JSON.stringify(value)}
                            </p>
                          </div>
                        ))}
                    </FieldGroup>
                  )}
                  <dl className="flex flex-col gap-2 break-all">
                    <div>
                      <dt className="font-medium">Scope</dt>
                      <dd>{managed ? "My Skills" : "Project"}</dd>
                    </div>
                    <div>
                      <dt className="font-medium">Source</dt>
                      <dd>{source.source}</dd>
                    </div>
                    {source.metadata?.origin && <div>
                      <dt className="font-medium">Origin</dt>
                      <dd>{[source.metadata.origin.type, source.metadata.origin.source, source.metadata.origin.path, source.metadata.origin.ref, source.metadata.origin.commit].filter(Boolean).join(" · ")}</dd>
                    </div>}
                    {source.provenance?.map((item) => (
                      <div key={item.source}>
                        <dt className="font-medium">Original source</dt>
                        <dd>{item.source}</dd>
                      </div>
                    ))}
                    {source.modified && (
                      <div>
                        <dt className="font-medium">Modified</dt>
                        <dd>
                          <time dateTime={source.modified}>
                            {new Date(source.modified).toLocaleString()}
                          </time>
                        </dd>
                      </div>
                    )}
                  </dl>
                  {!managed && <div className="flex flex-col gap-1">
                    <Badge variant={source.active ? "secondary" : "outline"}>
                      {source.active
                        ? "Active in Contextant"
                        : "Inactive in Contextant"}
                    </Badge>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={
                        dirty || (!source.canActivate && !source.active)
                      }
                      onClick={() => void changeActivation()}
                    >
                      {source.active ? "Deactivate" : "Activate"}
                    </Button>
                    <p className="text-muted-foreground">
                      Agents can discover this package independently.
                    </p>
                  </div>}
                  <div className="flex flex-col gap-1">
                    <strong>Validation</strong>
                    {!draftIssue && !source.issues.length && (
                      <span>
                        {dirty ? "Checks run before save." : "No issues found."}
                      </span>
                    )}
                    {draftIssue && (
                      <p className="text-destructive">{draftIssue}</p>
                    )}
                    {source.issues.map((issue) => (
                      <p key={issue} className="break-words text-destructive">
                        {issue}
                      </p>
                    ))}
                  </div>
                </div>
              </details>
            </ResizablePanel>
          </ResizablePanelGroup>
          <footer
            role="status"
            className="flex flex-wrap gap-x-3 gap-y-1 border-t pt-2 text-xs text-muted-foreground"
          >
            <span>{writable ? "Editable" : "Read only"}</span>
            {source.encoding && <span>{source.encoding}</span>}
            <span className="break-all">{file}</span>
            {notice && <span>{notice}</span>}
          </footer>
        </>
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
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review Skill Changes</DialogTitle>
            <DialogDescription>
              {path}/{file}
            </DialogDescription>
          </DialogHeader>
          <pre
            aria-label="Skill changes"
            className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted p-4 text-xs"
          >
            {review?.diff || "No differences."}
          </pre>
          <DialogFooter>
            <Button disabled={busy || !review} onClick={() => void save()}>
              Save to Disk
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {managed && (resourceAction || packageAction) && <ManagedActionDialog
        operation={resourceAction?.operation ?? packageAction!}
        from={resourceAction?.from}
        packages={[{ name: path }]}
        close={() => { setResourceAction(undefined); setPackageAction(undefined); }}
        done={(destination) => {
          if (packageAction === "rename" && destination) openSkill(destination);
          else if (packageAction === "trash" && destination) back();
          else if (resourceAction?.from && (file === resourceAction.from || file.startsWith(resourceAction.from + "/"))) openFile("SKILL.md");
          else void inspectDisk();
          setResourcePath("");
          setResourceAction(undefined);
          setPackageAction(undefined);
        }}
      />}
      {!managed && packageAction && (
        <SkillPackageDialog
          id={id}
          path={path}
          operation={packageAction}
          close={() => setPackageAction(undefined)}
          saved={(destination) => {
            setPackageAction(undefined);
            if (destination) openSkill(destination);
            else back();
          }}
        />
      )}
    </section>
  );
}
