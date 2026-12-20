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
import { ProjectContextImport } from "./ProjectContextImport";
import { api, json } from "./workspace";

export function ProjectArchive({
  id,
  projectName,
}: {
  id: string;
  projectName: string;
}) {
  const [context, setContext] = useState(true);
  const [skills, setSkills] = useState(false);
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
        ...json("POST", { includePrivate: context && includePrivate, mode: context ? skills ? "both" : "context" : "skills" }),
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
      const skippedSkills = Number(response.headers.get("X-Contextant-Skipped-Skills"));
      const status = [
        "ZIP download started.",
        skipped ? `Skipped ${skipped} Markdown ${skipped === 1 ? "file" : "files"} with possible secrets.` : "",
        skippedSkills ? `Skipped ${skippedSkills} skill ${skippedSkills === 1 ? "package" : "packages"} with possible secrets or excluded resources.` : "",
      ];
      setStatus(status.filter(Boolean).join(" "));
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
    <div className="flex flex-col gap-4">
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2">
            <FileArchive aria-hidden className="size-4 shrink-0 text-primary" />
            Download project resources
          </CardTitle>
          <Badge variant="outline">ZIP</Badge>
        </div>
        <CardDescription className="break-words">
          Choose the resources from {projectName} to include in this ZIP.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal">
            <Checkbox id="archive-context" checked={context} disabled={busy} onCheckedChange={setContext} />
            <FieldLabel htmlFor="archive-context">Context · .contextant/</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="archive-skills" checked={skills} disabled={busy} onCheckedChange={setSkills} />
            <FieldLabel htmlFor="archive-skills">Selected skills · .agents/skills/</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id="archive-private"
              checked={context && includePrivate}
              disabled={busy || !context}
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
        <Button disabled={busy || !context && !skills} onClick={() => void download()}>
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
    <ProjectContextImport id={id} />
    </div>
  );
}
