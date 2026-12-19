import { useState, type ReactNode } from "react";
import { FileArchive, FolderOpen } from "lucide-react";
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
import { contextRequest } from "./context-api";
import { api, json, type ProjectAction, type ProjectRecord } from "./workspace";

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
  const [name, setName] = useState("");
  const { busy, error, run, setError } = useOperation();

  return (
    <FormDialog
      title="Import Project"
      description="Open a Markdown ZIP as a new local Contextant project."
      close={close}
      busy={busy}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !archive || !name.trim()) return;
          void run(async () => {
            const record = await contextRequest<ProjectRecord>(
              api("projects/import", "", { name: name.trim() }),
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
              <FileArchive aria-hidden="true" className="size-4 text-primary" />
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
              Use the ZIP downloaded from a project's Export settings.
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
            <Button type="submit" disabled={busy || !archive || !name.trim()}>
              {busy && <Spinner data-icon="inline-start" />}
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
      description="Register a local directory or initialize Contextant in it."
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
                    ? "Existing Contextant project"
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
                  Inherit global context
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
    remove: "Remove from Contextant",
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

export function NewDocumentDialog({
  projectId,
  close,
  created,
}: {
  projectId: string;
  close: () => void;
  created: (path: string) => void;
}) {
  const [id, setId] = useState("");
  const { busy, error, run } = useOperation();
  return (
    <FormDialog
      title="New Context Document"
      description="Create a private Markdown source in this workspace scope."
      close={close}
      busy={busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const result = await contextRequest<{ path: string }>(
              api("contexts", projectId),
              json("POST", { id: id.trim() }),
            );
            created(result.path);
          });
        }}
      >
        <FieldGroup>
          <Field data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="context-name">Document name</FieldLabel>
            <Input
              id="context-name"
              value={id}
              onChange={(e) => setId(e.target.value)}
              disabled={busy}
              aria-invalid={Boolean(error)}
              placeholder="architecture"
              required
            />
            <FieldDescription>
              Use lowercase letters, numbers, and hyphens.
            </FieldDescription>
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
          <Button type="submit" disabled={busy || !id.trim()}>
            {busy && <Spinner data-icon="inline-start" />}Create Document
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}
