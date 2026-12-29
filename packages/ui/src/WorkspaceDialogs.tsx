import { useState, type ReactNode } from "react";
import { FolderOpen, Trash2, Upload } from "lucide-react";
import { formatContextName } from "@anything2context/core/context-name";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { resourceDestinations } from "@/resource-actions";
import { DestinationFolderSelect } from "@/DestinationFolderSelect";
import { contextRequest } from "@/context-api";
import { api, json, type ContextFilesData, type ProjectAction, type ProjectRecord } from "@/workspace";

export function InlineError({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

function FormDialog({
  title,
  description,
  close,
  busy,
  children,
}: {
  title: string;
  description: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-auto sm:max-w-lg"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

interface Inspection {
  path: string;
  initialized: boolean;
  registered: boolean;
  inheritGlobal: boolean;
}
interface Directories {
  directory: string;
  parent: string;
  children: string[];
}

export function ImportProjectDialog({
  close,
  imported,
}: {
  close: () => void;
  imported: (record: ProjectRecord) => void;
}) {
  const [archive, setArchive] = useState<File>();
  const [context, setContext] = useState(true);
  const [skills, setSkills] = useState(false);
  const [instructions, setInstructions] = useState(false);
  const [name, setName] = useState("");
  const { busy, error, run, setError } = useOperation();

  return (
    <FormDialog
      title="Import Project"
      description="Open a ZIP as a new local Anything2Context project."
      close={close}
      busy={busy}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !archive || !name.trim() || !context && !skills && !instructions) return;
          void run(async () => {
            const record = await contextRequest<ProjectRecord>(
              api("projects/import", "", {
                name: name.trim(),
                mode: context ? skills ? "both" : "context" : skills ? "skills" : "instructions",
                includeInstructions: String(instructions),
              }),
              {
                method: "POST",
                headers: { "Content-Type": "application/zip" },
                body: archive,
              },
            );
            imported(record);
          });
        }}
      >
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="project-import-file">
              Project ZIP
            </FieldLabel>
            <Input
              id="project-import-file"
              type="file"
              accept=".zip,application/zip"
              disabled={busy}
              required
              onChange={(event) => {
                const file = event.target.files?.[0];
                setArchive(file);
                setName(
                  file?.name
                    .replace(/(?:-context)?\.zip$/i, "")
                    .slice(0, 120) ?? "",
                );
                setError("");
              }}
            />
            <FieldDescription>
              Choose a legacy resource ZIP. For a backup ZIP, use Backup &amp; Restore.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="project-import-name">Project name</FieldLabel>
            <Input
              id="project-import-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
              maxLength={120}
              required
            />
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="import-context" checked={context} disabled={busy} onCheckedChange={setContext} />
            <FieldLabel htmlFor="import-context">Context · .a2c/</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="import-skills" checked={skills} disabled={busy} onCheckedChange={setSkills} />
            <FieldLabel htmlFor="import-skills">Skills · .agents/skills/</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="import-instructions" checked={instructions} disabled={busy} onCheckedChange={setInstructions} />
            <FieldLabel htmlFor="import-instructions">Native instructions</FieldLabel>
          </Field>
          {error && <InlineError>{error}</InlineError>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !archive || !name.trim() || !context && !skills && !instructions}>
              {busy ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" aria-hidden="true" />}
              {busy ? "Importing…" : "Import and open"}
            </Button>
          </DialogFooter>
        </FieldGroup>
      </form>
    </FormDialog>
  );
}

export function AddProjectDialog({
  close,
  added,
}: {
  close: () => void;
  added: (record: ProjectRecord) => void;
}) {
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [candidate, setCandidate] = useState<Inspection>();
  const [directories, setDirectories] = useState<Directories>();
  const [inheritGlobal, setInheritGlobal] = useState(true);
  const { busy, error, run, setError } = useOperation();
  async function browse(directory: string, select = true) {
    await run(async () => {
      const result = await contextRequest<Directories>(
        api("project-directories", "", { path: directory }),
      );
      setDirectories(result);
      if (select) {
        setPath(result.directory);
        setCandidate(undefined);
      }
    });
  }
  function submit() {
    return run(async () => {
      if (!candidate) {
        const inspected = await contextRequest<Inspection>(
          api("project-records/inspect"),
          json("POST", { path: path.trim() }),
        );
        setPath(inspected.path);
        setDirectories(undefined);
        if (inspected.registered)
          throw new Error("This directory is already registered.");
        setCandidate(inspected);
        setInheritGlobal(inspected.inheritGlobal);
        setName(
          (current) =>
            current.trim() || inspected.path.split(/[\\/]/).at(-1) || "",
        );
        return;
      }
      added(
        await contextRequest<ProjectRecord>(
          api("project-records"),
          json("POST", {
            path: candidate.path,
            name: name.trim(),
            initialize: !candidate.initialized,
            inheritGlobal,
          }),
        ),
      );
    });
  }
  return (
    <FormDialog
      title="Add Project"
      description="Register a local directory or initialize Anything2Context in it."
      close={close}
      busy={busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="project-name">Project name</FieldLabel>
            <Input
              id="project-name"
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field data-invalid={Boolean(error && !candidate)}>
            <FieldLabel htmlFor="project-path">Local directory</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <Input
                id="project-path"
                value={path}
                aria-invalid={Boolean(error && !candidate)}
                className="min-w-28 flex-1"
                disabled={busy}
                onChange={(e) => {
                  setPath(e.target.value);
                  setCandidate(undefined);
                  setError("");
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => browse(path, false)}
              >
                <FolderOpen data-icon="inline-start" />
                Browse Folder
              </Button>
            </div>
            <FieldDescription>
              Enter an absolute path or select a local folder.
            </FieldDescription>
          </Field>
          {directories && (
            <div
              className="flex max-h-44 flex-col gap-1 overflow-auto rounded-md border p-2"
              aria-label="Local directories"
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <Button
                  size="sm"
                  type="button"
                  variant="ghost"
                  disabled={
                    busy || directories.parent === directories.directory
                  }
                  onClick={() => browse(directories.parent)}
                >
                  Parent folder
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPath(directories.directory);
                    setDirectories(undefined);
                    setCandidate(undefined);
                  }}
                >
                  Use this folder
                </Button>
              </div>
              <p className="break-all px-2 font-mono text-xs text-muted-foreground">
                {directories.directory}
              </p>
              {directories.children.map((child) => (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  key={child}
                  disabled={busy}
                  className="justify-start"
                  title={child}
                  onClick={() => browse(child)}
                >
                  <FolderOpen data-icon="inline-start" />
                  <span className="truncate">
                    {child.split(/[\\/]/).at(-1)}
                  </span>
                </Button>
              ))}
            </div>
          )}
          {candidate && (
            <div className="flex flex-col gap-3">
              <div role="status">
                <Badge variant="secondary">
                  {candidate.initialized
                    ? "Existing Anything2Context project"
                    : "Ready to initialize"}
                </Badge>
              </div>
              <Field orientation="horizontal">
                <Checkbox
                  id="inherit-global"
                  checked={inheritGlobal}
                  disabled={busy || candidate.initialized}
                  onCheckedChange={setInheritGlobal}
                />
                <FieldLabel htmlFor="inherit-global">
                  Inherit shared settings and skills
                </FieldLabel>
              </Field>
            </div>
          )}
        </FieldGroup>
        {error && <InlineError>{error}</InlineError>}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={
              busy || !path.trim() || Boolean(candidate && !name.trim())
            }
          >
            {busy && <Spinner data-icon="inline-start" />}
            {candidate
              ? candidate.initialized
                ? "Register Project"
                : "Initialize & Register"
              : "Check Directory"}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}

export function ProjectActionDialog({
  record,
  action,
  close,
  done,
}: {
  record: ProjectRecord;
  action: ProjectAction;
  close: () => void;
  done: (record?: ProjectRecord) => void;
}) {
  const { busy, error, run } = useOperation();
  const [value, setValue] = useState(
    action === "rename" ? record.name : record.path,
  );
  const title = {
    rename: "Rename Project",
    relocate: "Relocate Project",
    remove: "Remove from Anything2Context",
  }[action];
  const description =
    action === "remove"
      ? "Remove the registration for " +
        record.name +
        ". The directory and files will be kept."
      : action === "relocate"
        ? "Choose the initialized directory at the project's new location."
        : "Change the name shown in the workspace.";
  function submit() {
    return run(async () => {
      const url = "/api/project-records/" + encodeURIComponent(record.id);
      if (action === "remove") {
        const response = await fetch(url, { method: "DELETE" });
        if (!response.ok)
          throw new Error(
            "Project could not be removed. Refresh the registry and try again.",
          );
        done();
        return;
      }
      done(
        await contextRequest<ProjectRecord>(
          url,
          json("PATCH", {
            [action === "rename" ? "name" : "path"]: value.trim(),
          }),
        ),
      );
    });
  }
  return (
    <FormDialog
      title={title}
      description={description}
      close={close}
      busy={busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {action !== "remove" && (
          <FieldGroup>
            <Field data-invalid={Boolean(error)}>
              <FieldLabel htmlFor="action-value">
                {action === "rename" ? "Project name" : "New local directory"}
              </FieldLabel>
              <Input
                id="action-value"
                aria-invalid={Boolean(error)}
                disabled={busy}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
              />
            </Field>
          </FieldGroup>
        )}
        {error && <InlineError>{error}</InlineError>}
        <DialogFooter>
          <Button
            variant="outline"
            type="button"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant={action === "remove" ? "destructive" : "default"}
            type="submit"
            disabled={busy || (action !== "remove" && !value.trim())}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {action === "remove" ? "Remove Project" : title}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}

export function ContextItemNameDialog({
  projectId,
  kind,
  folder,
  path,
  close,
  saved,
}: {
  projectId: string;
  kind: "document" | "folder";
  folder?: string;
  path?: string;
  close: () => void;
  saved: (path: string) => void;
}) {
  const document = kind === "document";
  const noun = document ? "Document" : "Folder";
  const parent = path?.slice(0, path.lastIndexOf("/") + 1) ?? "";
  const currentLeaf = path?.slice(parent.length) ?? "";
  const [value, setValue] = useState(document ? currentLeaf.slice(0, -3) : currentLeaf);
  const { busy, error, run } = useOperation();
  const name = value.trim();
  const nextLeaf = formatContextName(name, kind) + (document ? ".md" : "");
  return (
    <FormDialog
      title={`${path ? "Rename" : "New"} Context ${noun}`}
      description={path
        ? `Rename .a2c/${path}.`
        : document
          ? `Create a Markdown document in .a2c/${folder ? folder + "/" : ""}.`
          : `Create a folder in .a2c/${folder ? folder + "/" : ""}.`}
      close={close}
      busy={busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const result = path
              ? await contextRequest<{ path: string }>(
                  api(document ? "context" : "context-folders", projectId, { path }),
                  json("PATCH", { name }),
                )
              : await contextRequest<{ path: string }>(
                  api(document ? "contexts" : "context-folders", projectId),
                  json("POST", document ? { id: name, folder } : { name, folder }),
                );
            saved(result.path);
          });
        }}
      >
        <FieldGroup>
          <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="context-name">{document ? "Document name" : "Folder name"}</FieldLabel>
            <Input
              id="context-name"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={busy}
              aria-invalid={Boolean(error)}
              placeholder="architecture"
              required
            />
            {!path && (
              <FieldDescription>
                The name is formatted automatically when created.
              </FieldDescription>
            )}
            {path && name && (
              <FieldDescription className="break-all">
                New path <code>.a2c/{parent}{nextLeaf}</code>
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
        {error && <InlineError>{error}</InlineError>}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={close}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name || (Boolean(path) && nextLeaf === currentLeaf)}>
            {busy && <Spinner data-icon="inline-start" />}
            {path ? `Rename ${noun}` : `Create ${noun}`}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}

export function MoveContextItemDialog({
  projectId, kind, path, inventory, close, saved,
}: {
  projectId: string;
  kind: "document" | "folder";
  path: string;
  inventory: ContextFilesData;
  close: () => void;
  saved: (path: string) => void;
}) {
  const { busy, error, run } = useOperation();
  const folders = resourceDestinations(path, inventory.folders, inventory.files);
  const [folder, setFolder] = useState(folders[0] ?? "");
  const [review, setReview] = useState<{ token: string; affected: string[]; path: string }>();
  const url = api("context/move", projectId, { path });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {path.split("/").at(-1)} to...</DialogTitle>
          <DialogDescription className="break-words">.a2c/{path}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (busy || !folders.length) return;
          void run(async () => {
            if (review) {
              try {
                const result = await contextRequest<{ path: string }>(url, json("PUT", { kind, folder, token: review.token }));
                saved(result.path);
              } catch (error) {
                setReview(undefined);
                throw error;
              }
            } else {
              setReview(await contextRequest(url, json("POST", { kind, folder })));
            }
          });
        }}>
          <DestinationFolderSelect folders={folders} rootLabel="Context root" value={folder} disabled={busy || !!review} onChange={setFolder} />
          {review && (
            <div className="flex min-w-0 flex-col gap-2 text-sm">
              <p className="break-all">Destination <code>.a2c/{review.path}</code></p>
              <ul className="max-h-56 overflow-auto rounded-md border p-3 font-mono text-xs">
                {review.affected.map((entry) => <li className="break-all" key={entry}>{entry}</li>)}
              </ul>
            </div>
          )}
          {error && <InlineError>{error}</InlineError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !folders.length}>{review ? "Move" : "Review Changes"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteContextItemDialog({
  projectId,
  kind,
  path,
  close,
  deleted,
}: {
  projectId: string;
  kind: "document" | "folder";
  path: string;
  close: () => void;
  deleted: (trashPath: string) => void;
}) {
  const { busy, error, run } = useOperation();
  const folder = kind === "folder";
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{folder ? "Delete Context folder?" : "Delete Context document?"}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            Move <code>.a2c/{path}</code>
            {folder && " and all its contents"} to this project's local Trash.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <InlineError>{error}</InlineError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => void run(async () => {
              const { trashPath } = await contextRequest<{ trashPath: string }>(
                api(folder ? "context-folders" : "context", projectId, { path }),
                { method: "DELETE" },
              );
              deleted(trashPath);
            })}
          >
            {busy ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" aria-hidden="true" />}
            {folder ? "Delete folder" : "Delete document"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
