import { SkillActivationDialog, type SkillActivationReview } from "@/SkillActivationDialog";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  ArrowLeft,
  RefreshCw,
  File,
  FileText,
  Folder,
  PanelLeft,
  Save,
} from "lucide-react";
import {
  parseSkill,
  parseSkillFrontmatter,
  setSkillProperty,
  splitSkillMarkdown,
} from "@anything2context/core/skills";
import { renderDiff } from "@anything2context/core/diff";
import type { PanelImperativeHandle } from "react-resizable-panels";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { FullEditor } from "@/components/templates/full-editor";
import { ContextRequestError, contextRequest } from "@/context-api";
import {
  api,
  json,
  managedApi,
  type DraftContinuation,
  type DraftHandle,
} from "@/workspace";
import { ManagedActionDialog } from "@/ManagedSkillDialogs";
import { SkillCopyDialog } from "@/SkillCopyDialog";
import { downloadResourceZip } from "@/resource-download";
import { SkillPackageDialog } from "@/SkillPackageDialog";
import { SkillExplorer, type SkillResourceAction } from "@/SkillExplorer";
import { resourceParent } from "@/skill-resource-path";

interface SkillFile {
  name: string;
  text?: string;
  revision?: string;
  encoding?: string;
  modified?: string;
  source: string;
  absolutePath: string;
  writable: boolean;
  canManageFolders?: boolean;
  active: boolean;
  canActivate: boolean;
  issues: string[];
  diagnostics?: string[];
  directories: string[];
  files: string[];
  openableFiles: string[];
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
  function tree(folder: string) {
    return (
      <ul className="flex min-w-0 flex-col gap-0.5">
        {directories
          .filter((path) => resourceParent(path) === folder)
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
          .filter((path) => resourceParent(path) === folder)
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

interface SkillEditorProps {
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
}

function revealFile(expanded: ReadonlySet<string>, file: string) {
  const paths = new Set(expanded);
  for (let parent = resourceParent(file); parent; parent = resourceParent(parent))
    paths.add(parent);
  paths.add("");
  return paths;
}

export function SkillEditor({ file = "SKILL.md", ...props }: SkillEditorProps) {
  const [expanded, setExpanded] = useState(() => revealFile(new Set(), file));
  const [explorerHidden, setExplorerHidden] = useState(false);
  const [previousFile, setPreviousFile] = useState(file);
  const [explorerWidth, setExplorerWidth] = useState(240);
  const [descending, setDescending] = useState(false);
  const [foldersFirst, setFoldersFirst] = useState(true);
  if (file !== previousFile) {
    setPreviousFile(file);
    setExpanded(revealFile(expanded, file));
  }
  return (
    <SkillDocument
      key={file}
      {...props}
      file={file}
      expanded={expanded}
      setExpanded={setExpanded}
      explorerHidden={explorerHidden}
      toggleExplorer={() => setExplorerHidden((hidden) => !hidden)}
      explorerWidth={explorerWidth}
      setExplorerWidth={setExplorerWidth}
      descending={descending}
      sort={setDescending}
      foldersFirst={foldersFirst}
      setFoldersFirst={setFoldersFirst}
    />
  );
}

function SkillDocument({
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
  expanded,
  setExpanded,
  explorerHidden,
  toggleExplorer,
  explorerWidth,
  setExplorerWidth,
  descending,
  sort,
  foldersFirst,
  setFoldersFirst,
}: SkillEditorProps & {
  expanded: ReadonlySet<string>;
  setExpanded: (paths: Set<string>) => void;
  explorerHidden: boolean;
  toggleExplorer: () => void;
  explorerWidth: number;
  setExplorerWidth: (width: number) => void;
  descending: boolean;
  sort: (descending: boolean) => void;
  foldersFirst: boolean;
  setFoldersFirst: (first: boolean) => void;
}) {
  const explorerPanel = useRef<PanelImperativeHandle>(null);
  const fileUrl = (entry: string) => managed
    ? managedApi("/package", { name: path, file: entry })
    : api("projects/skill", id, { path, file: entry });
  const detailUrl = fileUrl(file);
  const manifestUrl = fileUrl("SKILL.md");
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
  const [packageAction, setPackageAction] = useState<"rename" | "trash" | "duplicate">();
  const [resourceAction, setResourceAction] = useState<SkillResourceAction>();
  const [missing, setMissing] = useState(false);
  const [review, setReview] = useState<{
    token: string;
    revision: string;
    text: string;
    diff: string;
    continuation?: DraftContinuation;
  }>();
  const dirty = source?.text !== undefined && draft !== source.text;
  const writable = !initialPreview && !missing && source?.writable === true;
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
      .catch(async (failure: Error) => {
        if (controller.signal.aborted) return;
        setError(failure.message);
        if (file === "SKILL.md" || !(failure instanceof ContextRequestError) || failure.status !== 404) return;
        try {
          const manifest = await contextRequest<SkillFile>(manifestUrl, { signal: controller.signal });
          if (controller.signal.aborted) return;
          setSource({ ...manifest, text: undefined, revision: undefined, writable: false });
          setMissing(true);
        } catch (error) {
          if (!controller.signal.aborted) setError((error as Error).message);
        }
      });
    return () => controller.abort();
  }, [detailUrl, file, manifestUrl]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const loadDiskCopy = useCallback((document: SkillFile) => {
    setSource(document);
    setDraft(document.text ?? "");
    setExternal(undefined);
    setMissing(false);
    setError("");
    setNotice("");
    setVisualUnsafe(false);
    setGeneration((current) => current + 1);
  }, []);

  const revision = source?.revision;
  const inspectDisk = useCallback(async () => {
    try {
      const latest = await contextRequest<SkillFile>(detailUrl);
      if (!dirty) {
        if (latest.revision === revision && !missing) {
          setSource(latest);
          setError("");
        } else loadDiskCopy(latest);
        return;
      }
      setMissing(false);
      setExternal(latest.revision !== revision ? latest : undefined);
      setSource((current) => current && ({
        ...current, files: latest.files, directories: latest.directories, openableFiles: latest.openableFiles,
        canManageFolders: latest.canManageFolders, writable: latest.writable,
      }));
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
      if (file !== "SKILL.md" && failure instanceof ContextRequestError && failure.status === 404) {
        setMissing(true);
        setExternal(undefined);
        try {
          const manifest = await contextRequest<SkillFile>(manifestUrl);
          setSource((current) => current && ({
            ...current, files: manifest.files, directories: manifest.directories, openableFiles: manifest.openableFiles,
            canManageFolders: manifest.canManageFolders,
          }));
        } catch (error) {
          setError((error as Error).message);
        }
      }
    }
  }, [detailUrl, dirty, file, loadDiskCopy, manifestUrl, missing, revision]);

  const refreshExplorer = useCallback(async () => {
    setBusy(true);
    await inspectDisk();
    setBusy(false);
  }, [inspectDisk]);

  const reportExplorer = useCallback((message: string, error?: boolean) => {
    if (error) setError(message);
    else setNotice(message);
  }, []);

  async function exportPackage() {
    setBusy(true);
    try {
      const headers = await (managed ? downloadResourceZip(
        managedApi("/export"),
        json("POST", { names: [path], includeProvenance: false }),
        "anything2context-skills.zip",
      ) : downloadResourceZip(
        api("projects/archive", id),
        json("POST", { mode: "skills", skillPaths: [path] }),
        "project-skills.zip",
      ));
      const skipped = Number(headers.get(managed ? "X-Contextant-Omitted" : "X-Contextant-Skipped-Skills"));
      reportExplorer(skipped ? "The package was omitted by the ZIP export checks." : "Skill ZIP downloaded.", !!skipped);
    } catch (error) {
      reportExplorer((error as Error).message, true);
    } finally {
      setBusy(false);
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

  const [activation, setActivation] = useState<{
    url: string;
    enabled: boolean;
    review: SkillActivationReview;
  }>();
  async function changeActivation() {
    if (!source) return;
    setError("");
    const enabled = !source.active;
    const url = api("projects/skill/activation", id, { path });
    try {
      const { review } = await contextRequest<{ review?: SkillActivationReview }>(
        url,
        json("POST", { enabled }),
      );
      if (review) setActivation({ url, enabled, review });
      else setSource({ ...source, active: enabled });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const canSave = dirty && writable && !busy && !draftIssue;
  const canManageResources = !initialPreview && source?.canManageFolders === true;
  const bodyForView = file === "SKILL.md" ? body : draft;
  const projectHeader = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const header = projectHeader.current;
    const section = header?.parentElement;
    const workspace = section?.closest('[data-slot="workspace-content"]');
    if (!header || !section || !workspace) return;

    const measure = () => {
      const height = header.getBoundingClientRect().height;
      section.style.setProperty("--skill-header-height", `${height}px`);
      section.style.setProperty(
        "--skill-sidebar-height",
        `${workspace.clientHeight - height}px`,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(workspace);
    measure();
    return () => observer.disconnect();
  }, [managed]);

  const modeControls = source?.text !== undefined &&
      (managed ? /\.md$/i : /\.(?:md|markdown)$/i).test(file) && (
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
          spacing={managed ? 1 : 0}
          variant={managed ? undefined : "outline"}
          className={managed ? "self-start border bg-muted p-1" : "self-start"}
        >
          {file === "SKILL.md" && (
            <ToggleGroupItem value="visual">Visual</ToggleGroupItem>
          )}
          <ToggleGroupItem value="raw">
            {managed ? "Raw Markdown" : "Markdown"}
          </ToggleGroupItem>
          <ToggleGroupItem value="preview">Preview</ToggleGroupItem>
        </ToggleGroup>
      );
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
      <header
        ref={managed ? undefined : projectHeader}
        data-project-skill-header={!managed ? "" : undefined}
        className={
          managed
            ? "flex flex-wrap items-center justify-between gap-3 border-b pb-3"
            : "sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-background py-3"
        }
      >
        <div className="min-w-0">
          <Button variant="ghost" size="sm" onClick={back}>
            <ArrowLeft data-icon="inline-start" /> Back to Skills
          </Button>
          <h2 className="mt-1 break-all text-xl font-semibold">
            {source?.name ?? path.split("/").at(-1)}
          </h2>
          {managed && (
            <p className="break-all font-mono text-xs text-muted-foreground">
              {path}/{file}
            </p>
          )}
        </div>
        {source && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label={explorerHidden ? "Show Explorer" : "Hide Explorer"}
              title={explorerHidden ? "Show Explorer" : "Hide Explorer"}
              aria-expanded={!explorerHidden}
              aria-controls={explorerHidden ? undefined : "skill-explorer"}
              onClick={toggleExplorer}
            >
              <PanelLeft aria-hidden="true" />
            </Button>
            {dirty && <Badge variant="outline">Unsaved changes</Badge>}
            <Button disabled={!canSave} onClick={() => void preview()}>
              <Save data-icon="inline-start" /> Save Changes
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={dirty ? "Compare with disk" : "Inspect disk copy"}
              title={dirty ? "Compare with disk" : "Inspect disk copy"}
              disabled={busy}
              onClick={() => void refreshExplorer()}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          </div>
        )}
        {!managed && modeControls && <div className="w-full">{modeControls}</div>}
      </header>
      {error && (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-line">
            {error}
          </AlertDescription>
        </Alert>
      )}
      {draftIssue && (
        <Alert variant="destructive">
          <AlertDescription>{draftIssue}</AlertDescription>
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
          <ResizablePanelGroup
            className={
              managed
                ? "block! min-w-0 xl:flex!"
                : "isolate block! min-w-0 xl:flex! xl:overflow-clip! [&_.full-editor-toolbar-slot]:static"
            }
            onLayoutChanged={(_, { isUserInteraction }) => {
              if (isUserInteraction && explorerPanel.current)
                setExplorerWidth(explorerPanel.current.getSize().inPixels);
            }}
          >
            {!explorerHidden && (
              <ResizablePanel
                id="skill-explorer-panel"
                panelRef={explorerPanel}
                defaultSize={explorerWidth + "px"}
                minSize="200px"
                maxSize="400px"
                groupResizeBehavior="preserve-pixel-size"
                className={
                  managed
                    ? "mb-3 h-[min(40dvh,20rem)] min-w-0 xl:mb-0 xl:h-[max(16rem,calc(100dvh-13rem))]"
                    : "mb-3 h-[min(40dvh,20rem)] min-w-0 xl:sticky xl:top-(--skill-header-height) xl:mb-0 xl:h-[max(16rem,calc(100dvh-13rem))] xl:max-h-(--skill-sidebar-height)!"
                }
              >
                <SkillExplorer
                  name={source.name}
                  files={source.files}
                  openableFiles={source.openableFiles ?? []}
                  directories={source.directories}
                  current={file}
                  expanded={expanded}
                  setExpanded={setExpanded}
                  packagePath={path}
                  packageHandlers={{
                    ...(canManageResources ? {
                      rename: { run: () => setPackageAction("rename"), disabled: busy || dirty || !!source.issues.length },
                      trash: { run: () => setPackageAction("trash"), disabled: busy || dirty || (!managed && source.active) },
                    } : {}),
                    ...(!source.issues.length ? {
                      duplicate: { run: () => setPackageAction("duplicate"), disabled: busy || dirty },
                      exportZip: { run: () => void exportPackage(), disabled: busy },
                    } : {}),
                  }}
                  descending={descending}
                  sort={sort}
                  foldersFirst={foldersFirst}
                  setFoldersFirst={setFoldersFirst}
                  canManage={canManageResources}
                  busy={busy || !!review}
                  dirty={dirty}
                  open={openFile}
                  refresh={refreshExplorer}
                  act={setResourceAction}
                  report={reportExplorer}
                />
              </ResizablePanel>
            )}
            {!explorerHidden && (
              <ResizableHandle className="hidden xl:flex" aria-label="Resize skill explorer" />
            )}
            <ResizablePanel
              id="skill-document-panel"
              minSize="38%"
              className="mb-3 min-w-0 xl:mb-0 xl:px-3"
            >
              <div className="flex min-w-0 flex-col gap-3">
                {managed && modeControls}
                {(missing && !dirty) || source.text === undefined ? (
                  <Alert>
                    <AlertDescription>
                      {missing ? "This file is missing from the package." : file === "SKILL.md"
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
              id="skill-properties-panel"
              defaultSize="24%"
              minSize="16%"
              className={
                managed ? "min-w-0 xl:pl-3" : "min-w-0 xl:overflow-clip! xl:pl-3"
              }
            >
              <details
                open
                className={
                  managed
                    ? "min-w-0 rounded-lg border bg-card"
                    : "min-w-0 rounded-lg border bg-card xl:sticky xl:top-(--skill-header-height) xl:max-h-(--skill-sidebar-height) xl:overflow-auto"
                }
              >
                <summary className="cursor-pointer border-b px-3 py-2 text-sm font-medium">
                  Properties
                </summary>
                <div
                  role="group"
                  aria-label="Properties"
                  className="flex min-w-0 flex-col gap-4 p-3 text-xs"
                >
                  {!managed && (
                    <Card size="sm" className="gap-2 bg-muted/40">
                      <CardHeader className="items-center">
                        <CardTitle>Anything2Context</CardTitle>
                        <CardAction className="row-span-1">
                          <Badge
                            variant={source.active ? "default" : "secondary"}
                          >
                            {source.active ? "Active" : "Inactive"}
                          </Badge>
                        </CardAction>
                        <CardDescription className="col-span-full text-xs">
                          Agents can discover this package independently.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={
                            dirty || (!source.canActivate && !source.active)
                          }
                          onClick={() => void changeActivation()}
                        >
                          {source.active ? "Deactivate" : "Activate"}
                        </Button>
                      </CardContent>
                    </Card>
                  )}
                  {file === "SKILL.md" && (
                    <FieldGroup className={managed ? undefined : "gap-4"}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          {managed ? (
                            <strong>Name</strong>
                          ) : (
                            <p className="text-muted-foreground">Name</p>
                          )}
                          <p className="wrap-anywhere font-medium">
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
                      <Field className={managed ? undefined : "gap-1"}>
                        <FieldLabel
                          htmlFor="skill-description"
                          className={
                            managed ? undefined : "text-xs text-muted-foreground"
                          }
                        >
                          Description
                        </FieldLabel>
                        <Textarea
                          id="skill-description"
                          className={
                            managed ? undefined : "min-h-28 resize-y bg-muted/40"
                          }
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
                      {managed &&
                        Object.entries(metadata)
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
                  <dl
                    className={
                      managed
                        ? "flex flex-col gap-2 break-all"
                        : "grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 wrap-anywhere [&>div]:contents [&_dt]:text-muted-foreground"
                    }
                  >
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
                  {!!source.diagnostics?.length && (
                    <div className="flex flex-col gap-1">
                      <strong>Source and activation</strong>
                      {source.diagnostics.map((message) => <p key={message}>{message}</p>)}
                    </div>
                  )}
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
      {(resourceAction || (managed && packageAction)) && <ManagedActionDialog
        operation={resourceAction?.operation ?? packageAction!}
        resource={resourceAction}
        packageFiles={source?.files}
        packageFolders={source?.directories}
        projectResourceUrl={!managed ? api("projects/skill/resource", id, { path }) : undefined}
        packages={[{ name: path }]}
        close={() => { setResourceAction(undefined); setPackageAction(undefined); }}
        done={(destination, backup) => {
          if (backup) toast.add({ title: "Resource moved to private trash", description: backup, type: "success" });
          if ((packageAction === "rename" || packageAction === "duplicate") && destination) openSkill(destination);
          else if (packageAction === "trash" && destination) back();
          else if (resourceAction?.operation === "copy" && destination) {
            setExpanded(revealFile(expanded, destination));
            if (!dirty && source?.openableFiles.includes(resourceAction.from)) openFile(destination);
            else void refreshExplorer();
          } else if (resourceAction && "from" in resourceAction) {
            const { from, operation } = resourceAction;
            const inside = (entry: string) => entry === from || entry.startsWith(from + "/");
            const next = new Set([...expanded].flatMap((entry) =>
              !inside(entry) ? [entry] : operation === "move" && destination
                ? [destination + entry.slice(from.length)] : [],
            ));
            setExpanded(destination && operation === "move" ? revealFile(next, destination) : next);
            if (inside(file)) openFile(operation === "move" && destination
              ? destination + file.slice(from.length) : "SKILL.md");
            else void refreshExplorer();
          } else {
            if (destination && resourceAction) setExpanded(revealFile(expanded, destination));
            void refreshExplorer();
          }
          setResourceAction(undefined);
          setPackageAction(undefined);
        }}
      />}
      {!managed && packageAction === "duplicate" && source && (
        <SkillCopyDialog
          id={id}
          path={path}
          name={source.name}
          duplicate
          close={() => setPackageAction(undefined)}
          saved={(destination) => { setPackageAction(undefined); openSkill(destination); }}
        />
      )}
      {!managed && packageAction && packageAction !== "duplicate" && (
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
      {activation && (
        <SkillActivationDialog
          {...activation}
          close={() => setActivation(undefined)}
          saved={(active) => setSource((current) => current && { ...current, active })}
        />
      )}
    </section>
  );
}
