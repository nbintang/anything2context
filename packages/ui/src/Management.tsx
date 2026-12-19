import { useImperativeHandle, useState, type Ref } from "react";
import { Check, ChevronDown, FileOutput, RefreshCw } from "lucide-react";
import { renderDiff } from "@contextant/core/diff";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { contextRequest } from "./context-api";
import { InlineError } from "./WorkspaceDialogs";
import {
  agentNames,
  api,
  json,
  type DraftHandle,
  useResource,
} from "./workspace";

import { ProviderSettings } from "./ProviderSettings";

export function SettingsWorkspace({
  id,
  theme,
  setTheme,
  setDirty,
  draftHandle,
  onSaved,
  refresh,
}: {
  id: string;
  theme: boolean;
  setTheme: (dark: boolean) => void;
  setDirty: (dirty: boolean) => void;
  draftHandle: Ref<DraftHandle>;
  onSaved: () => void;
  refresh: number;
}) {
  const [aiFile, setAiFile] = useState(false);
  const settingsUrl = api("settings", id, aiFile ? { section: "ai" } : {});
  const data = useResource<{ source: string; path: string }>(
    settingsUrl,
    refresh,
  );
  const [draft, setDraft] = useState<{ source: string; before: string }>();
  const [review, setReview] = useState<{
    diff: string;
    afterSave?: () => void;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function reviewDraft(afterSave?: () => void) {
    if (!draft) return;
    setError("");
    const tooLarge =
      draft.before.split("\n").length * draft.source.split("\n").length >
      1_000_000;
    setReview({
      diff: tooLarge
        ? renderDiff(draft.before, "") + "\n" + renderDiff("", draft.source)
        : renderDiff(draft.before, draft.source),
      afterSave,
    });
  }
  useImperativeHandle(draftHandle, () => ({
    review: reviewDraft,
    discard: () => setDraft(undefined),
  }));
  async function save() {
    setBusy(true);
    setError("");
    try {
      await contextRequest(settingsUrl, json("PUT", draft));
      setDraft(undefined);
      setDirty(false);
      toast.add({ title: "Configuration saved", type: "success" });
      onSaved();
      review?.afterSave?.();
      setReview(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="flex max-w-4xl flex-col gap-6">
      {id && <ProviderSettings key={id} id={id} refresh={refresh} />}
      {!id && (
        <section className="flex flex-wrap items-center justify-between gap-3 border-b pb-5">
          <div>
            <h2 className="font-semibold">Appearance</h2>
            <p className="text-sm text-muted-foreground">
              Theme preference for this browser.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant={theme ? "outline" : "secondary"}
              aria-pressed={!theme}
              onClick={() => setTheme(false)}
            >
              Light
            </Button>
            <Button
              variant={theme ? "secondary" : "outline"}
              aria-pressed={theme}
              onClick={() => setTheme(true)}
            >
              Dark
            </Button>
          </div>
        </section>
      )}
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="font-semibold">
            {aiFile
              ? "AI provider configuration"
              : id
                ? "Project configuration"
                : "Global configuration"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {aiFile
              ? "Configure provider references and privacy in settings.ai."
              : "Edit inheritance, agent targets, and skill activation in config.yaml."}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={!!draft || busy}
          onClick={() => setAiFile(!aiFile)}
        >
          {aiFile ? "Show general settings" : "Manage AI provider settings"}
        </Button>
        {data.error && <InlineError>{data.error}</InlineError>}
        {!data.data && !data.error && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading configuration…
          </p>
        )}
        {data.data && !draft && (
          <div className="flex flex-wrap items-baseline gap-3">
            <Button
              variant="outline"
              onClick={() =>
                setDraft({
                  source: data.data!.source,
                  before: data.data!.source,
                })
              }
            >
              Edit configuration
            </Button>
            <code className="break-all text-xs text-muted-foreground">
              {data.data.path}
            </code>
          </div>
        )}
        {draft && (
          <>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="settings-source">
                  Configuration YAML
                </FieldLabel>
                <Textarea
                  id="settings-source"
                  className="min-h-64 font-mono"
                  spellCheck={false}
                  value={draft.source}
                  onChange={(e) => {
                    const source = e.target.value;
                    setDraft({ ...draft, source });
                    setDirty(source !== draft.before);
                  }}
                />
              </Field>
            </FieldGroup>
            <div className="flex gap-2">
              <Button
                disabled={draft.source === draft.before}
                onClick={() => reviewDraft()}
              >
                Review changes
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setDraft(undefined);
                  setDirty(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </>
        )}
      </section>
      <AlertDialog
        open={Boolean(review)}
        onOpenChange={(open) => {
          if (!open && !busy) setReview(undefined);
        }}
      >
        <AlertDialogContent className="max-w-[calc(100%-2rem)]! sm:max-w-2xl!">
          <AlertDialogHeader>
            <AlertDialogTitle>Review configuration</AlertDialogTitle>
            <AlertDialogDescription>
              Confirm the changes to {data.data?.path}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <pre
            tabIndex={0}
            aria-label="Configuration diff"
            className="max-h-[55dvh] overflow-auto rounded-md border bg-muted p-3 text-xs"
          >
            {review?.diff}
          </pre>
          {error && <InlineError>{error}</InlineError>}
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy && <Spinner data-icon="inline-start" />}Save Configuration
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface ExportFile {
  path: string;
  target: string;
  existing: boolean;
  status: "changed" | "up-to-date";
  diff?: string;
}
interface ExportPreview {
  token: string;
  files: ExportFile[];
}
export function ExportWorkspace({
  id,
  targets,
}: {
  id: string;
  targets: string[];
}) {
  const [privateContext, setPrivateContext] = useState(false);
  const [preview, setPreview] = useState<ExportPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [count, setCount] = useState(0);
  async function run(apply: boolean) {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      if (apply && preview) {
        const result = await contextRequest<{ written: number }>(
          api("export", id),
          { method: "PUT", headers: { "If-Match": preview.token } },
        );
        setCount(result.written);
        setSaved(true);
        setPreview(undefined);
        toast.add({ title: "Export complete", type: "success" });
      } else {
        setPreview(undefined);
        setPreview(
          await contextRequest<ExportPreview>(
            api("export", id, { includePrivate: String(privateContext) }),
            { method: "POST" },
          ),
        );
      }
    } catch (e) {
      setPreview(undefined);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const labels = targets.length ? targets : Object.keys(agentNames);
  const changed = preview?.files.some((file) => file.status === "changed");
  return (
    <section className="flex flex-col gap-4" aria-label="Export context">
      <div className="flex flex-wrap gap-1.5">
        {labels.map((id) => (
          <Badge variant="outline" key={id}>
            {agentNames[id] ?? id}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="private-export"
            checked={privateContext}
            disabled={busy}
            onCheckedChange={(v) => {
              setPrivateContext(v);
              setPreview(undefined);
              setSaved(false);
            }}
          />
          <FieldLabel htmlFor="private-export">
            Include private context in project files
          </FieldLabel>
        </Field>
        <Button disabled={busy} onClick={() => run(false)}>
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <RefreshCw data-icon="inline-start" />
          )}
          Preview Export
        </Button>
      </div>
      {error && <InlineError>{error}</InlineError>}
      {saved && (
        <p role="status" className="text-sm">
          Export complete. {count} {count === 1 ? "file" : "files"} written.
        </p>
      )}
      {preview && (
        <>
          {!changed && (
            <p role="status" className="text-sm text-muted-foreground">
              All target files are up to date.
            </p>
          )}
          <div className="divide-y rounded-lg border bg-card">
            {preview.files.map((file) => (
              <details key={file.path} open={file.status === "changed"}>
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-3 text-sm [&::-webkit-details-marker]:hidden">
                  {file.diff ? (
                    <ChevronDown aria-hidden="true" className="size-4" />
                  ) : (
                    <Check aria-hidden="true" className="size-4" />
                  )}
                  <span className="font-medium">
                    {agentNames[file.target] ?? file.target}
                  </span>
                  <code className="min-w-0 break-all text-xs text-muted-foreground">
                    {file.path}
                  </code>
                  <Badge
                    variant={file.diff ? "secondary" : "outline"}
                    className="ml-auto"
                  >
                    {file.diff
                      ? file.existing
                        ? "Update existing"
                        : "Create file"
                      : "Up to date"}
                  </Badge>
                </summary>
                {file.diff && (
                  <pre
                    tabIndex={0}
                    aria-label={"Diff for " + file.path}
                    className="max-h-96 overflow-auto border-t bg-muted/50 p-4 text-xs"
                  >
                    {file.diff}
                  </pre>
                )}
              </details>
            ))}
          </div>
          {changed && (
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => run(true)}>
                <FileOutput data-icon="inline-start" />
                Confirm Export
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setPreview(undefined)}
              >
                Cancel
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
