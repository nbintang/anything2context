import { SkillFolderBrowser } from "@/SkillFolderBrowser";
import type { RegistrySelection } from "@anything2context/core";
import type { SkillPackagePreview } from "@anything2context/core/file-preview";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { SkillFilterSelect } from "@/SkillFilterSelect";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { contextRequest } from "@/context-api";
import { FilePreview } from "@/FilePreview";
import { api, json, managedApi, useResource } from "@/workspace";

interface ImportRow {
  id: string;
  name: string;
  origin: { path?: string };
  status: string;
  overwrite: boolean;
  canImport: boolean;
  manifestDiff?: string;
  validation: {
    status: string;
    issues: { code: string; message: string; file: string }[];
  };
  files: { path: string; change: string }[];
}

type ImportPreview = { id: string; token: string; rows: ImportRow[] };

type Decision = { id: string; action: string; name?: string };
type Source = "zip" | "folder" | "github";

function ImportFileChanges({ id, row }: { id: string; row: ImportRow }) {
  const [file, setFile] = useState<string>();
  const url = file === undefined ? undefined : managedApi("/import/resource", { id, candidate: row.id, file });
  const { data, error } = useResource<SkillPackagePreview>(url, 0);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className="max-h-36 overflow-auto font-mono text-xs">
        {row.files.map(({ path, change }) => (
          <li className="break-all" key={path}>
            {change === "removed" ? `${change} · ${path}` : (
              <Button className="h-auto justify-start whitespace-normal text-left" variant={file === path ? "secondary" : "ghost"} size="xs" aria-pressed={file === path} onClick={() => setFile(file === path ? undefined : path)}>
                {change} · {path}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {url && <FilePreview url={url} data={data?.resource} error={error} loading={!data && !error} />}
    </div>
  );
}

export function ManagedSkillImport({
  close,
  done,
  selection,
  catalog,
}: {
  close: () => void;
  done: () => void;
  selection?: { ids: string[]; projectId?: string };
  catalog?: RegistrySelection & { name: string };
}) {
  const [source, setSource] = useState<Source>("zip");
  const [file, setFile] = useState<File>();
  const [path, setPath] = useState("");
  const [folders, setFolders] = useState<{
    directory: string;
    parent: string;
    children: string[];
  }>();
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState("branch");
  const [ref, setRef] = useState("");
  const [directory, setDirectory] = useState("");
  const [preview, setPreview] = useState<ImportPreview>();
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [results, setResults] =
    useState<{ name: string; status: string; error?: string }[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      if (preview) {
        const result = await contextRequest<NonNullable<typeof results>>(
          managedApi("/import"),
          json("PUT", {
            id: preview.id,
            token: preview.token,
            decisions: Object.values(decisions),
          }),
        );
        setResults(result);
      } else {
        const request = catalog
          ? json("POST", { type: "registry", id: catalog.id, commit: catalog.commit })
          : selection
          ? json("POST", { type: "agent-sources", ...selection })
          : source === "zip" && file
            ? {
                method: "POST",
                headers: { "Content-Type": "application/zip" },
                body: file,
              }
            : json(
                "POST",
                source === "folder"
                  ? { type: source, path }
                  : { type: source, url, kind, ref, directory },
              );
        const review = await contextRequest<ImportPreview>(
          managedApi("/import"),
          request,
        );
        setPreview(review);
        setDecisions(
          Object.fromEntries(
            review.rows.map((row) => [row.id, { id: row.id, action: "skip" }]),
          ),
        );
      }
    } catch (error) {
      setError((error as Error).message);
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }
  async function browse(directory: string) {
    setBusy(true);
    setError("");
    try {
      const result = await contextRequest<NonNullable<typeof folders>>(
        api("project-directories", "", { path: directory }),
      );
      setFolders(result);
      setPath(result.directory);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function dismiss() {
    if (preview && !results)
      void contextRequest(managedApi("/import", { id: preview.id }), {
        method: "DELETE",
      }).catch(() => undefined);
    if (results) done();
    else close();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) dismiss();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {results
              ? "Import Results"
              : preview
                ? "Review Import"
                : "Import Skills"}
          </DialogTitle>
          <DialogDescription>
            {results
              ? "Review the outcome for each package."
              : preview
                ? "Select the packages to import and review any replacements."
                : catalog
                  ? "Fetch " + catalog.name + " at the indexed revision and review the package."
                  : selection
                  ? `Review ${selection.ids.length} selected local packages before importing.`
                  : "Choose a ZIP, local directory, or public GitHub repository."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {results ? (
            <ul className="flex flex-col gap-2 text-sm">
              {results.map((item, index) => (
                <li key={item.name + index}>
                  <strong>{item.name}</strong> · {item.status}
                  {item.error && " · " + item.error}
                </li>
              ))}
            </ul>
          ) : preview ? (
            <div className="flex flex-col gap-3">
              {!preview.rows.length && <p>No skill packages found.</p>}
              {preview.rows.map((row) => {
                const decision = decisions[row.id];
                const invalid = row.validation.status === "invalid";
                return (
                  <Card size="sm" key={row.id} className="min-w-0">
                    <CardHeader>
                      <CardTitle>{row.name}</CardTitle>
                      <CardDescription>
                        {row.status}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2 text-sm">
                      {row.origin.path && (
                        <code className="break-all text-xs">
                          {row.origin.path}
                        </code>
                      )}
                      {invalid &&
                        row.validation.issues.map((issue, index) => (
                          <p key={issue.code + index}>
                            {issue.file} · {issue.message}
                          </p>
                        ))}
                      <Field>
                        <FieldLabel htmlFor={"import-" + row.id}>
                          Import decision for {row.name}
                        </FieldLabel>
                        <SkillFilterSelect
                          id={"import-" + row.id}
                          value={decision?.action ?? "skip"}
                          disabled={invalid || busy}
                          onChange={(action) =>
                            setDecisions({
                              ...decisions,
                              [row.id]: {
                                id: row.id,
                                action,
                                name: row.name + "-copy",
                              },
                            })
                          }
                          items={[
                            { value: "skip", label: "Skip" },
                            ...(row.canImport
                              ? [{ value: "import", label: "Import" }]
                              : []),
                            ...(row.overwrite
                              ? [
                                  {
                                    value: "overwrite",
                                    label: "Overwrite after review",
                                  },
                                ]
                              : []),
                            { value: "duplicate", label: "Keep both" },
                          ]}
                        />
                      </Field>
                      {decision?.action === "duplicate" && (
                        <Field>
                          <FieldLabel htmlFor={"import-name-" + row.id}>
                            New name
                          </FieldLabel>
                          <Input
                            id={"import-name-" + row.id}
                            required
                            value={decision.name ?? ""}
                            onChange={(event) =>
                              setDecisions({
                                ...decisions,
                                [row.id]: {
                                  ...decision,
                                  name: event.target.value,
                                },
                              })
                            }
                          />
                        </Field>
                      )}
                      {decision?.action === "overwrite" && row.manifestDiff && (
                        <pre
                          className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border p-2 text-xs"
                          aria-label="SKILL.md diff"
                        >
                          {row.manifestDiff}
                        </pre>
                      )}
                      <Collapsible
                        key={
                          decision?.action === "overwrite"
                            ? "overwrite"
                            : "review"
                        }
                        defaultOpen={decision?.action === "overwrite"}
                      >
                        <CollapsibleTrigger
                          render={<Button size="sm" variant="outline" />}
                        >
                          Package files
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <ImportFileChanges id={preview.id} row={row} />
                        </CollapsibleContent>
                      </Collapsible>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : selection || catalog ? null : (
            <>
              <ToggleGroup
                aria-label="Import source"
                value={[source]}
                onValueChange={([value]) => {
                  if (!busy && value) setSource(value as Source);
                }}
              >
                <ToggleGroupItem value="zip">ZIP Archive</ToggleGroupItem>
                <ToggleGroupItem value="folder">Local Folder</ToggleGroupItem>
                <ToggleGroupItem value="github">GitHub</ToggleGroupItem>
              </ToggleGroup>
              {source === "zip" ? (
                <Field>
                  <FieldLabel htmlFor="managed-import-zip">
                    ZIP archive
                  </FieldLabel>
                  <div
                    className="rounded-md border border-dashed p-4"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!busy) setFile(event.dataTransfer.files[0]);
                    }}
                  >
                    <Input
                      id="managed-import-zip"
                      type="file"
                      accept=".zip,application/zip"
                      disabled={busy}
                      onChange={(event) => setFile(event.target.files?.[0])}
                    />
                    {file && (
                      <p className="mt-2 break-all text-xs">{file.name}</p>
                    )}
                  </div>
                </Field>
              ) : source === "folder" ? (
                <Field>
                  <FieldLabel htmlFor="managed-import-folder">
                    Absolute local folder path
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id="managed-import-folder"
                      value={path}
                      required
                      disabled={busy}
                      onChange={(event) => setPath(event.target.value)}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        disabled={busy}
                        onClick={() => void browse(path)}
                      >
                        Browse Folders
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  {folders && (
                    <SkillFolderBrowser
                      folders={folders}
                      busy={busy}
                      browse={(path) => void browse(path)}
                    />
                  )}
                </Field>
              ) : (
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="managed-import-url">
                      Public repository URL
                    </FieldLabel>
                    <Input
                      id="managed-import-url"
                      type="url"
                      required
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="managed-import-ref-type">
                      Revision type
                    </FieldLabel>
                    <SkillFilterSelect
                      id="managed-import-ref-type"
                      value={kind}
                      onChange={setKind}
                      items={[
                        { value: "branch", label: "Branch" },
                        { value: "tag", label: "Tag" },
                        { value: "commit", label: "Commit" },
                      ]}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="managed-import-ref">
                      Branch, tag, or commit
                    </FieldLabel>
                    <Input
                      id="managed-import-ref"
                      value={ref}
                      placeholder="Default branch"
                      onChange={(event) => setRef(event.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="managed-import-subdirectory">
                      Repository subdirectory
                    </FieldLabel>
                    <Input
                      id="managed-import-subdirectory"
                      value={directory}
                      onChange={(event) => setDirectory(event.target.value)}
                    />
                  </Field>
                </FieldGroup>
              )}
            </>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={dismiss}
            >
              {results ? "Done" : "Cancel"}
            </Button>
            {!results && (
              <Button
                type="submit"
                disabled={
                  busy ||
                  (preview
                    ? !Object.values(decisions).some(
                        (decision) => decision.action !== "skip",
                      )
                    : !selection && !catalog && source === "zip" && !file)
                }
              >
                {busy ? (
                  <>
                    <Spinner data-icon="inline-start" />
                    Working…
                  </>
                ) : preview ? (
                  "Import Selected Packages"
                ) : selection ? (
                  "Review Selected Packages"
                ) : catalog ? (
                  "Download and Review"
                ) : (
                  "Find Packages"
                )}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
