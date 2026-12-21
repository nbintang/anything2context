import { useState } from "react";
import { Upload } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { contextRequest } from "./context-api";
import { api, json } from "./workspace";

interface Copy {
  source: string;
  destination: string;
}
interface ImportPreview {
  token: string;
  files: (Copy & { status: string })[];
}
interface MigrationPreview {
  token: string;
  files: Copy[];
  conflicts: string[];
  skills?: { copies: Copy[]; conflicts: { name: string }[]; invalid: { path: string }[] };
}

export function ProjectContextImport({ id }: { id: string }) {
  const [files, setFiles] = useState<ImportPreview["files"]>();
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState<ImportPreview>();
  const [migration, setMigration] = useState<MigrationPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const instructions = api("projects/context-import", id);
  const layout = api("projects/layout-migration", id);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Project import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import Context</CardTitle>
        <CardDescription>Copy local agent instructions into <code>.contextant/</code>. Pick and collect skills from the project Skills page.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
            const result = await contextRequest<ImportPreview>(instructions, json("POST", {}));
            setFiles(result.files);
            setSelected([]);
            setReview(undefined);
          })}>Find Agent Instructions</Button>
        </div>
        {files && (files.length ? (
          <FieldSet>
            <FieldLegend>Instruction files</FieldLegend>
            <FieldGroup>{files.map(file => (
              <Field key={file.source} orientation="horizontal">
                <Checkbox id={"import-" + file.source} disabled={busy || file.status !== "new"} checked={selected.includes(file.source)} onCheckedChange={checked => {
                  setSelected(current => checked ? [...current, file.source] : current.filter(path => path !== file.source));
                  setReview(undefined);
                }} />
                <FieldLabel htmlFor={"import-" + file.source} className="break-all">
                  {file.source} → {file.destination} · {file.status}
                </FieldLabel>
              </Field>
            ))}</FieldGroup>
          </FieldSet>
        ) : <p className="text-sm text-muted-foreground">No supported agent instruction files found.</p>)}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {migration && <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
          <h3 className="font-medium">Legacy layout</h3>
          {!migration.files.length && !migration.skills?.copies.length && <p>No legacy files need copying.</p>}
          {[...migration.files, ...(migration.skills?.copies ?? [])].map(file => <code key={file.source} className="break-all text-xs">{file.source} → {file.destination}</code>)}
          {[...migration.conflicts, ...(migration.skills?.conflicts.map(conflict => conflict.name) ?? []), ...(migration.skills?.invalid.map(item => item.path) ?? [])].map(item => <p key={item} className="break-all text-destructive">{item}</p>)}
        </div>}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {!!files?.length && <Button variant="outline" disabled={busy || !selected.length} onClick={() => void run(async () => {
          setReview(await contextRequest<ImportPreview>(instructions, json("POST", { selected })));
          setStatus("Review the selected source and destination paths above.");
        })}>Preview Import</Button>}
        {review && <Button disabled={busy} onClick={() => void run(async () => {
          const options = json("POST", { selected });
          await contextRequest(instructions, { ...options, headers: { ...options.headers, "If-Match": review.token } });
          setReview(undefined);
          setFiles(undefined);
          setStatus("Context imported.");
        })}><Upload data-icon="inline-start" aria-hidden="true" /> Import Selected</Button>}
        <Button variant="outline" disabled={busy} onClick={() => void run(async () => setMigration(await contextRequest<MigrationPreview>(layout)))}>Preview Legacy Migration</Button>
        {migration && (!!migration.files.length || !!migration.skills?.copies.length) && <Button disabled={busy || !!migration.conflicts.length || !!migration.skills?.conflicts.length || !!migration.skills?.invalid.length} onClick={() => void run(async () => {
          await contextRequest(layout, { method: "POST", headers: { "If-Match": migration.token } });
          setMigration(undefined);
          setStatus("Layout migrated. Legacy files are preserved.");
        })}>Apply Migration</Button>}
        <span role="status" className="text-sm text-muted-foreground">{status}</span>
      </CardFooter>
    </Card>
  );
}

