import { useRef, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { FileUploadArea } from "@/components/reui/file-upload-area";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { useFileUpload } from "@/hooks/use-file-upload";
import { contextRequest } from "./context-api";
import { api } from "./workspace";

const maxZipSize = 72 * 1024 * 1024;

export function SkillZipImport({
  id,
  refresh,
  emptyActions,
}: {
  id: string;
  refresh: () => void;
  emptyActions?: ReactNode;
}) {
  const importing = useRef(false);
  const [filename, setFilename] = useState("");
  const [failure, setFailure] = useState("");

  async function importZip(file: File) {
    if (importing.current) return;
    importing.current = true;
    setFilename(file.name);
    setFailure("");
    try {
      const result = await contextRequest<{ imported: string[] }>(
        api("projects/skills/import", id),
        {
          method: "POST",
          headers: { "Content-Type": "application/zip" },
          body: file,
        },
      );
      const count = result.imported.length;
      toast.add({
        type: "success",
        title: `Imported ${count} skill ${count === 1 ? "package" : "packages"}.`,
      });
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not import the ZIP.",
      );
    } finally {
      importing.current = false;
      setFilename("");
      actions.clearFiles();
      refresh();
    }
  }

  const [{ isDragging, errors }, actions] = useFileUpload({
    accept: ".zip",
    maxSize: maxZipSize,
    generatePreview: false,
    onFilesAdded: ([entry]) => {
      if (entry?.file instanceof File) void importZip(entry.file);
    },
    onError: () => setFailure(""),
  });

  return (
    <FileUploadArea
      actions={actions}
      isDragging={isDragging}
      title="Drop a skills ZIP here"
      heading={emptyActions ? "No skills detected" : undefined}
      inputLabel="Skills ZIP"
      disabled={Boolean(filename)}
      hint={
        <>
          <Badge variant="outline">ZIP</Badge>
          <span>One archive, up to 72 MiB. Imports into .agents/skills/.</span>
        </>
      }
    >
      {emptyActions}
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
}
