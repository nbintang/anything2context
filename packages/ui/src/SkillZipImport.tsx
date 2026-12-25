import { useRef, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import type {
  SkillImportResolution,
  SkillImportResult,
} from "@anything2context/core/skills";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { FileUploadArea } from "@/components/reui/file-upload-area";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { useFileUpload } from "@/hooks/use-file-upload";
import { ContextRequestError, contextRequest } from "./context-api";
import { api } from "./workspace";

const maxZipSize = 72 * 1024 * 1024;
type PendingImport = Extract<SkillImportResult, { conflicts: unknown }> & {
  file: File;
};

export function SkillZipImport({
  id,
  refresh,
  open,
  onClose,
  emptyActions,
}: {
  id: string;
  refresh: () => void;
  open: boolean;
  onClose: () => void;
  emptyActions?: ReactNode;
}) {
  const importing = useRef(false);
  const [filename, setFilename] = useState("");
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState<PendingImport>();

  async function importZip(
    file: File,
    review?: { resolution: SkillImportResolution; token: string },
  ) {
    if (importing.current) return;
    importing.current = true;
    setFilename(file.name);
    setFailure("");
    let shouldRefresh = true;
    try {
      const result = await contextRequest<SkillImportResult>(
        api(
          "projects/skills/import",
          id,
          review ? { resolution: review.resolution } : undefined,
        ),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/zip",
            ...(review && { "If-Match": review.token }),
          },
          body: file,
        },
      );
      if ("conflicts" in result) {
        shouldRefresh = false;
        setPending({ ...result, file });
        return;
      }
      setPending(undefined);
      onClose();
      const count = result.imported.length;
      toast.add({
        type: "success",
        title: `Imported ${count} skill ${count === 1 ? "package" : "packages"}.`,
      });
    } catch (error) {
      setPending(undefined);
      setFailure(
        review && error instanceof ContextRequestError && error.status === 412
          ? "Skills changed since you opened the review. Choose the ZIP again to review the current packages."
          : error instanceof Error ? error.message : "Could not import the ZIP.",
      );
    } finally {
      importing.current = false;
      setFilename("");
      actions.clearFiles();
      if (shouldRefresh) refresh();
    }
  }

  const [{ isDragging, errors }, actions] = useFileUpload({
    accept: ".zip",
    maxSize: maxZipSize,
    generatePreview: false,
    onFilesAdded: ([entry]) => {
      if (!pending && entry?.file instanceof File) void importZip(entry.file);
    },
    onError: () => setFailure(""),
  });

  const busy = Boolean(filename);
  const canOverwrite = pending?.conflicts.every(
    (conflict) => conflict.replacement,
  );
  function confirm(resolution: SkillImportResolution) {
    if (pending)
      void importZip(pending.file, { resolution, token: pending.token });
  }

  const upload = (
    <FileUploadArea
      actions={actions}
      isDragging={isDragging}
      title="Drop a skills ZIP here"
      heading={!open && emptyActions ? "No skills detected" : undefined}
      inputLabel="Skills ZIP"
      disabled={busy || Boolean(pending)}
      hint={
        <>
          <Badge variant="outline">ZIP</Badge>
          <span>
            One archive, up to 72 MiB. Imports into .agents/skills/.
          </span>
        </>
      }
    >
      {!open && emptyActions}
      {(failure || errors.length > 0) && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertDescription className="break-words">
            {failure || errors.join(" ")}
          </AlertDescription>
        </Alert>
      )}
      <div
        role="status"
        className="flex min-w-0 items-center gap-2 break-all text-sm text-muted-foreground empty:sr-only"
      >
        {filename && (
          <>
            <Spinner aria-hidden="true" /> Importing {filename}…
          </>
        )}
      </div>
    </FileUploadArea>
  );

  return (
    <>
      {!open && emptyActions && upload}
      <Dialog
        open={open && !pending}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !importing.current) {
            setFailure("");
            actions.clearFiles();
            onClose();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Import Skills</DialogTitle>
          </DialogHeader>
          {upload}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(pending)}
        onOpenChange={(open) => {
          if (!open && !importing.current) setPending(undefined);
        }}
      >
        <AlertDialogContent className="w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-[size=default]:max-w-2xl data-[size=default]:sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Duplicate skills found</AlertDialogTitle>
            <AlertDialogDescription>
              Your choice applies to every conflict in {pending?.file.name}.
              Continuing also imports any new packages. Overwriting replaces
              complete packages and saves private backups.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            {pending?.conflicts.map((conflict) => (
              <li
                key={conflict.name}
                className="flex flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm"
              >
                <p className="break-all font-medium">{conflict.name}</p>
                <ul
                  aria-label="Existing packages"
                  className="break-all font-mono text-xs text-muted-foreground"
                >
                  {conflict.existingPaths.map((path) => (
                    <li key={path}>{path}</li>
                  ))}
                </ul>
                <p className="break-all text-muted-foreground">
                  Add Duplicate saves <code>{conflict.duplicatePath}</code>.
                </p>
                {conflict.replacement ? (
                  <details open={pending.conflicts.length === 1}>
                    <summary className="cursor-pointer break-all font-medium">
                      Review overwrite of{" "}
                      <code>{conflict.replacement.path}</code>
                    </summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-2 text-xs">
                      {conflict.replacement.manifestDiff ||
                        "SKILL.md is unchanged."}
                    </pre>
                    <ul
                      aria-label="Changed package files"
                      className="mt-2 break-all text-xs"
                    >
                      {conflict.replacement.files.map(({ path, status }) => (
                        <li key={path}>
                          <span className="capitalize">{status}</span>{" "}
                          <code>{path}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p className="text-muted-foreground">
                    {conflict.overwriteBlocked}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={busy || !canOverwrite}
              onClick={() => confirm("overwrite")}
            >
              Overwrite
            </Button>
            <Button disabled={busy} onClick={() => confirm("duplicate")}>
              {busy && <Spinner aria-hidden="true" data-icon="inline-start" />}
              Add Duplicate
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
