import { useEffect, useRef, useState } from "react";
import { Download, FileArchive } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { api, json } from "./workspace";

export function ProjectArchive({
  id,
  projectName,
}: {
  id: string;
  projectName: string;
}) {
  const [includePrivate, setIncludePrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef<AbortController>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(api("projects/archive", id), {
        ...json("POST", { includePrivate }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(
          failure?.error ?? "Could not prepare the project archive.",
        );
      }
      const archive = await response.blob();
      if (controller.signal.aborted) return;
      const filename = /filename="([\w-]+\.zip)"/i.exec(
        response.headers.get("Content-Disposition") ?? "",
      )?.[1];
      const href = URL.createObjectURL(archive);
      const link = document.createElement("a");
      link.href = href;
      link.download = filename ?? "project-context.zip";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30_000);
      const skipped = Number(response.headers.get("X-Contextant-Skipped-Secrets"));
      setStatus(
        skipped
          ? `ZIP download started. Skipped ${skipped} Markdown ${skipped === 1 ? "file" : "files"} with possible secrets.`
          : "ZIP download started.",
      );
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "Could not download the archive.",
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2">
            <FileArchive aria-hidden className="size-4 shrink-0 text-primary" />
            Download project Markdown
          </CardTitle>
          <Badge variant="outline">ZIP</Badge>
        </div>
        <CardDescription className="break-words">
          Context, skills, README, and other Markdown from {projectName}.
          The ZIP keeps the original folder structure.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal">
            <Checkbox
              id="archive-private"
              checked={includePrivate}
              disabled={busy}
              onCheckedChange={setIncludePrivate}
            />
            <FieldLabel htmlFor="archive-private">
              Include private Markdown
            </FieldLabel>
          </Field>
        </FieldGroup>
        {error && (
          <Alert variant="destructive" className="mt-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => void download()}>
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Download data-icon="inline-start" />
          )}
          {busy ? "Preparing ZIP…" : "Download ZIP"}
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {status}
        </span>
      </CardFooter>
    </Card>
  );
}
