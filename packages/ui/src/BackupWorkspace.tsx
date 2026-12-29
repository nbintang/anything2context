import { useState } from "react";
import { Archive, Download, FolderInput, Upload } from "lucide-react";
import type {
  BackupManifest,
  BackupOptions,
  RestoreOptions,
} from "@anything2context/core";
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
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { contextRequest } from "@/context-api";
import { json, useResource, type ProjectRecord } from "@/workspace";

interface BackupReview {
  manifest: BackupManifest;
  canDownload: boolean;
  token: string;
}
interface RestoreReview {
  token: string;
  canApply: boolean;
  writeCount: number;
  warnings: string[];
  files: {
    name: string;
    destination: string;
    action: string;
    diff?: string;
    before?: { sha256: string };
    after?: { sha256: string };
  }[];
}
type Inspection = { manifest: BackupManifest; legacy: boolean };

function ManifestSummary({
  manifest,
  legacy,
}: {
  manifest: BackupManifest;
  legacy?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Archive className="size-4" aria-hidden />
        <strong>
          {manifest.backup_type === "full"
            ? "Full application"
            : "Project backup"}
        </strong>
        <Badge variant="secondary">
          {legacy ? "Legacy ZIP" : "ZIP v" + manifest.schema_version}
        </Badge>
        {!manifest.complete && <Badge variant="outline">Partial backup</Badge>}
        {manifest.categories.includes("enhancement-history") && (
          <Badge variant="outline">Includes AI enhancement history</Badge>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {manifest.files.length} files · {manifest.projects.length} projects
        {!legacy &&
          " · Anything2Context " +
            manifest.app_version +
            " · " +
            new Date(manifest.created_at).toLocaleString()}
      </p>
      {manifest.categories.length > 0 && (
        <p className="text-sm">{manifest.categories.join(" · ")}</p>
      )}
      {manifest.projects.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {manifest.projects.map((project) => (
            <li key={project.id} className="break-all">
              {project.name}
              {project.originalPath && (
                <span className="text-muted-foreground">
                  {" "}
                  · {project.originalPath}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {manifest.unavailable.map((project) => (
        <Alert key={project.id}>
          <AlertDescription>
            {project.name} · {project.reason}
          </AlertDescription>
        </Alert>
      ))}
      {manifest.dependencies.length > 0 && (
        <details className="text-sm">
          <summary>
            Shared block dependencies ({manifest.dependencies.length})
          </summary>
          <ul>
            {manifest.dependencies.map((item) => (
              <li key={item.project + "/" + item.pin}>
                {item.pin} · {item.status}
              </li>
            ))}
          </ul>
        </details>
      )}
      {manifest.warnings.length > 0 && (
        <details className="text-sm">
          <summary>
            Review exclusions and warnings ({manifest.warnings.length})
          </summary>
          <ul>
            {manifest.warnings.map((warning, index) => (
              <li className="break-all" key={index}>
                {warning}
              </li>
            ))}
          </ul>
        </details>
      )}
      {manifest.files.length > 0 && (
        <details className="text-sm">
          <summary>File inventory</summary>
          <ul className="max-h-56 overflow-auto font-mono text-xs">
            {manifest.files.map((file) => (
              <li key={file.path} className="break-all">
                {file.path} · {file.bytes} bytes
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function BackupWorkspace({
  id,
  onSaved,
  refresh,
}: {
  id: string;
  onSaved: () => void;
  refresh: number;
}) {
  const projects = useResource<{ projects: ProjectRecord[] }>(
    "/api/project-records",
    refresh,
  );
  const [options, setOptions] = useState<BackupOptions>(
    id ? { type: "project", project: id } : { type: "full" },
  );
  const [backup, setBackup] = useState<BackupReview>();
  const [archive, setArchive] = useState<File>();
  const [inspection, setInspection] = useState<Inspection>();
  const [restore, setRestore] = useState<RestoreOptions>({
    mode: "merge",
    destinations: {},
  });
  const [review, setReview] = useState<RestoreReview>();
  const [conflicts, setConflicts] = useState<RestoreReview["files"]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const list = projects.data?.projects ?? [];

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError("");
    setResult("");
    try {
      await work();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Backup or restore failed.",
      );
    } finally {
      setBusy("");
    }
  }
  function editBackup(next: BackupOptions) {
    setOptions(next);
    setBackup(undefined);
  }
  function editRestore(next: RestoreOptions, keepConflicts = false) {
    setRestore(next);
    setReview(undefined);
    if (!keepConflicts) setConflicts([]);
    setConfirmed(false);
  }
  async function inspect(file: File) {
    setInspection(undefined);
    setArchive(undefined);
    const inspected = await contextRequest<Inspection>("/api/restore/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/zip" },
      body: file,
    });
    const full = inspected.manifest.backup_type === "full";
    const mode = full
      ? list.length
        ? "merge"
        : "fresh"
      : id
        ? "merge"
        : "new";
    editRestore({
      mode,
      destinations: Object.fromEntries(
        inspected.manifest.projects.flatMap((project) => {
          const destination = list.find(
            (entry) =>
              entry.available && entry.id === (id && !full ? id : project.id),
          );
          return destination && mode !== "new"
            ? [[project.id, destination.path]]
            : [];
        }),
      ),
    });
    setArchive(file);
    setInspection(inspected);
  }
  function restoreBody() {
    const body = new FormData();
    body.set("archive", archive!);
    body.set("options", JSON.stringify(restore));
    return body;
  }
  async function download() {
    if (!backup) return;
    const response = await fetch("/api/backup?download=1", {
      ...json("POST", options),
      headers: { "Content-Type": "application/json", "If-Match": backup.token },
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      throw new Error(failure?.error ?? "Could not download the backup.");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = options.project
      ? options.project + ".a2c.zip"
      : "anything2context-backup.zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {result && (
        <Alert role="status">
          <AlertDescription>{result}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Download a backup</CardTitle>
          <CardDescription>
            Save portable Anything2Context files in a ZIP. Source repositories and
            sign-in credentials stay on this device.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            {!id && (
              <>
                <Field>
                  <FieldLabel htmlFor="backup-scope">Scope</FieldLabel>
                  <NativeSelect
                    id="backup-scope"
                    value={options.type}
                    disabled={Boolean(busy)}
                    onChange={(event) =>
                      editBackup({
                        type:
                          event.target.value === "full" ? "full" : "project",
                        includeEnhancementHistory: options.includeEnhancementHistory,
                      })
                    }
                  >
                    <NativeSelectOption value="full">
                      Full application
                    </NativeSelectOption>
                    <NativeSelectOption value="project">
                      One project
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                {options.type === "project" && (
                  <Field>
                    <FieldLabel htmlFor="backup-project">Project</FieldLabel>
                    <NativeSelect
                      id="backup-project"
                      disabled={Boolean(busy)}
                      value={options.project ?? ""}
                      onChange={(event) =>
                        editBackup({
                          ...options,
                          project: event.target.value || undefined,
                        })
                      }
                    >
                      <NativeSelectOption value="">
                        Choose a project
                      </NativeSelectOption>
                      {list.map((project) => (
                        <NativeSelectOption value={project.id} key={project.id}>
                          {project.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {projects.error && (
                      <FieldDescription>{projects.error}</FieldDescription>
                    )}
                  </Field>
                )}
              </>
            )}
            <Field orientation="horizontal">
              <Checkbox
                id="backup-enhancement-history"
                disabled={Boolean(busy)}
                checked={Boolean(options.includeEnhancementHistory)}
                onCheckedChange={(value) =>
                  editBackup({ ...options, includeEnhancementHistory: value })
                }
              />
              <div>
                <FieldLabel htmlFor="backup-enhancement-history">
                  Include enhancement history
                </FieldLabel>
                <FieldDescription>
                  Include the log of AI enhancement requests and their outcomes.
                </FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal">
              <Checkbox id="backup-instructions" disabled={Boolean(busy)}
                checked={Boolean(options.includeInstructions)}
                onCheckedChange={(value) => editBackup({ ...options, includeInstructions: value })} />
              <FieldLabel htmlFor="backup-instructions">Include portable native instructions</FieldLabel>
            </Field>
            {options.type === "project" && (
              <Field orientation="horizontal">
                <Checkbox
                  id="backup-dependencies"
                  disabled={Boolean(busy)}
                  checked={Boolean(options.includeDependencies)}
                  onCheckedChange={(value) =>
                    editBackup({ ...options, includeDependencies: value })
                  }
                />
                <FieldLabel htmlFor="backup-dependencies">
                  Include pinned shared blocks
                </FieldLabel>
              </Field>
            )}
            {options.type === "full" &&
              (options.allowPartial ||
                Boolean(backup?.manifest.unavailable.length)) && (
                <Field orientation="horizontal">
                  <Checkbox
                    id="backup-partial"
                    disabled={Boolean(busy)}
                    checked={Boolean(options.allowPartial)}
                    onCheckedChange={(value) =>
                      editBackup({ ...options, allowPartial: value })
                    }
                  />
                  <FieldLabel htmlFor="backup-partial">
                    Allow a partial backup with unavailable projects
                  </FieldLabel>
                </Field>
              )}
          </FieldGroup>
          {backup && <ManifestSummary manifest={backup.manifest} />}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={
              Boolean(busy) || (options.type === "project" && !options.project)
            }
            onClick={() =>
              void run("Preparing backup", async () =>
                setBackup(
                  await contextRequest("/api/backup", json("POST", options)),
                ),
              )
            }
          >
            Preview backup
          </Button>
          {backup?.canDownload && (
            <Button
              disabled={Boolean(busy)}
              onClick={() => void run("Downloading backup", download)}
            >
              <Download data-icon="inline-start" /> Download ZIP
            </Button>
          )}
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Restore a backup</CardTitle>
          <CardDescription>
            Open an Anything2Context ZIP, map its projects, and review changes before
            writing to disk.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="restore-archive">
                <Upload aria-hidden="true" className="size-4" />
                Import backup ZIP
              </FieldLabel>
              <Input
                id="restore-archive"
                type="file"
                accept=".zip,application/zip"
                disabled={Boolean(busy)}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void run("Inspecting archive", () => inspect(file));
                  event.target.value = "";
                }}
              />
              {archive && <FieldDescription>{archive.name}</FieldDescription>}
            </Field>
            {inspection && (
              <>
                <ManifestSummary
                  manifest={inspection.manifest}
                  legacy={inspection.legacy}
                />
                <Field>
                  <FieldLabel htmlFor="restore-mode">Restore mode</FieldLabel>
                  <NativeSelect
                    id="restore-mode"
                    value={restore.mode}
                    disabled={Boolean(busy)}
                    onChange={(event) =>
                      editRestore({
                        ...restore,
                        mode: event.target.value as RestoreOptions["mode"],
                        conflicts: undefined,
                      })
                    }
                  >
                    {inspection.manifest.backup_type === "full" ? (
                      <NativeSelectOption value="fresh">
                        Restore into a fresh installation
                      </NativeSelectOption>
                    ) : (
                      <NativeSelectOption value="new">
                        Import as a new project
                      </NativeSelectOption>
                    )}
                    <NativeSelectOption value="merge">
                      {inspection.manifest.backup_type === "full"
                        ? "Merge with this installation"
                        : "Merge into a registered project"}
                    </NativeSelectOption>
                    <NativeSelectOption value="replace">
                      {inspection.manifest.backup_type === "full"
                        ? "Replace portable application data"
                        : "Replace a registered project"}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                {inspection.manifest.categories.includes("instructions") && (
                  <Field orientation="horizontal">
                    <Checkbox id="restore-instructions" disabled={Boolean(busy)}
                      checked={restore.includeInstructions !== false}
                      onCheckedChange={(value) => editRestore({ ...restore, includeInstructions: value, conflicts: undefined })} />
                    <FieldLabel htmlFor="restore-instructions">Restore native instructions</FieldLabel>
                  </Field>
                )}
                {inspection.manifest.projects.length > 0 && (
                  <FieldSet>
                    <FieldLegend>Destination directories</FieldLegend>
                    <FieldGroup>
                      {inspection.manifest.projects.map((project) => {
                        const value = restore.destinations[project.id];
                        const update = (path: string | null | undefined) => {
                          const destinations = { ...restore.destinations };
                          if (path === undefined)
                            delete destinations[project.id];
                          else destinations[project.id] = path;
                          editRestore({
                            ...restore,
                            destinations,
                            conflicts: undefined,
                          });
                        };
                        const choosingExisting =
                          inspection.manifest.backup_type === "project" &&
                          restore.mode !== "new";
                        return (
                          <Field key={project.id}>
                            <FieldLabel htmlFor={"restore-path-" + project.id}>
                              {project.name}
                            </FieldLabel>
                            {choosingExisting ? (
                              <NativeSelect
                                id={"restore-path-" + project.id}
                                value={value ?? ""}
                                disabled={Boolean(busy)}
                                onChange={(event) =>
                                  update(event.target.value || undefined)
                                }
                              >
                                <NativeSelectOption value="">
                                  Choose a registered project
                                </NativeSelectOption>
                                {list
                                  .filter((item) => item.available)
                                  .map((item) => (
                                    <NativeSelectOption
                                      key={item.id}
                                      value={item.path}
                                    >
                                      {item.name}
                                    </NativeSelectOption>
                                  ))}
                              </NativeSelect>
                            ) : (
                              <Input
                                id={"restore-path-" + project.id}
                                value={value ?? ""}
                                placeholder="Absolute path to an existing directory"
                                disabled={Boolean(busy) || value === null}
                                onChange={(event) =>
                                  update(event.target.value || undefined)
                                }
                              />
                            )}
                            {!choosingExisting && (
                              <Field orientation="horizontal">
                                <Checkbox
                                  id={"defer-" + project.id}
                                  checked={value === null}
                                  disabled={Boolean(busy)}
                                  onCheckedChange={(checked) =>
                                    update(checked ? null : undefined)
                                  }
                                />
                                <FieldLabel htmlFor={"defer-" + project.id}>
                                  Defer registration
                                </FieldLabel>
                              </Field>
                            )}
                          </Field>
                        );
                      })}
                    </FieldGroup>
                  </FieldSet>
                )}
              </>
            )}
            {conflicts.length > 0 && (
              <FieldSet>
                <FieldLegend>Resolve conflicts</FieldLegend>
                <FieldGroup>
                  {conflicts.map((file, index) => (
                    <Field key={file.name}>
                      <FieldLabel
                        htmlFor={"restore-conflict-" + index}
                        className="break-all"
                      >
                        {file.name}
                      </FieldLabel>
                      <NativeSelect
                        id={"restore-conflict-" + index}
                        value={restore.conflicts?.[file.name] ?? ""}
                        disabled={Boolean(busy)}
                        onChange={(event) => {
                          const choice = event.target.value;
                          const choices = { ...restore.conflicts };
                          if (choice === "keep" || choice === "replace")
                            choices[file.name] = choice;
                          else delete choices[file.name];
                          editRestore({ ...restore, conflicts: choices }, true);
                        }}
                      >
                        <NativeSelectOption value="">
                          Choose which file to keep
                        </NativeSelectOption>
                        <NativeSelectOption value="keep">
                          Keep destination file
                        </NativeSelectOption>
                        <NativeSelectOption value="replace">
                          Use backup file
                        </NativeSelectOption>
                      </NativeSelect>
                      {file.diff && (
                        <details className="text-sm">
                          <summary>Show diff</summary>
                          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border p-2">
                            {file.diff}
                          </pre>
                        </details>
                      )}
                    </Field>
                  ))}
                </FieldGroup>
              </FieldSet>
            )}
          </FieldGroup>
          {review && (
            <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-4">
              <p role="status" className="text-sm">
                <strong>{review.writeCount} file changes</strong> ·{" "}
                {review.canApply
                  ? "Ready for confirmation"
                  : "Conflicts require review"}
              </p>
              <ul className="max-h-96 overflow-auto text-sm">
                {review.files.map((file) => (
                  <li
                    key={file.name}
                    className="flex flex-col gap-1 border-b py-2 last:border-0"
                  >
                    <div className="flex gap-2">
                      <Badge variant="outline">{file.action}</Badge>
                      <span className="break-all font-mono text-xs">
                        {file.destination}
                      </span>
                    </div>
                    {file.diff && (
                      <details>
                        <summary>Show diff</summary>
                        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border p-2">
                          {file.diff}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
              {review.warnings.length > 0 && (
                <details className="text-sm">
                  <summary>Restore warnings ({review.warnings.length})</summary>
                  <ul>
                    {review.warnings.map((warning, index) => (
                      <li className="break-all" key={index}>
                        {warning}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {review.canApply && review.writeCount > 0 && (
                <Field orientation="horizontal">
                  <Checkbox
                    id="confirm-restore"
                    checked={confirmed}
                    disabled={Boolean(busy)}
                    onCheckedChange={setConfirmed}
                  />
                  <FieldLabel htmlFor="confirm-restore">
                    I reviewed the destinations and file changes.
                  </FieldLabel>
                </Field>
              )}
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!archive || Boolean(busy)}
            onClick={() =>
              void run("Planning restore", async () => {
                setConfirmed(false);
                setReview(undefined);
                const next = await contextRequest<RestoreReview>(
                  "/api/restore",
                  { method: "POST", body: restoreBody() },
                );
                setReview(next);
                setConflicts(
                  next.files.filter((file) => file.action === "conflict"),
                );
              })
            }
          >
            Review restore
          </Button>
          {review?.canApply && review.writeCount > 0 && (
            <Button
              variant={restore.mode === "replace" ? "destructive" : "default"}
              disabled={!confirmed || Boolean(busy)}
              onClick={() =>
                void run("Applying restore", async () => {
                  const token = review.token;
                  setReview(undefined);
                  setConfirmed(false);
                  const applied = await contextRequest<{
                    written: number;
                    snapshot?: string;
                  }>("/api/restore", {
                    method: "PUT",
                    headers: { "If-Match": token },
                    body: restoreBody(),
                  });
                  setResult(
                    "Restored " +
                      applied.written +
                      " files." +
                      (applied.snapshot
                        ? " Snapshot " + applied.snapshot + "."
                        : ""),
                  );
                  setConflicts([]);
                  onSaved();
                })
              }
            >
              <FolderInput data-icon="inline-start" /> Confirm restore
            </Button>
          )}
        </CardFooter>
      </Card>
      {busy && (
        <p className="text-sm text-muted-foreground" role="status">
          {busy}…
        </p>
      )}
    </div>
  );
}
