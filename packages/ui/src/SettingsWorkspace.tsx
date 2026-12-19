import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { Download, SlidersHorizontal, Sparkles } from "lucide-react";
import type { SettingsChange, SettingsForm } from "@contextant/core";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { contextRequest } from "./context-api";
import { ProviderSettings } from "./ProviderSettings";
import { ProjectArchive } from "./ProjectArchive";
import {
  AiSettingsFields,
  GeneralSettingsFields,
  SettingsPanel,
} from "./SettingsFields";
import { InlineError } from "./WorkspaceDialogs";
import { api, json, useResource, type DraftHandle } from "./workspace";

interface Snapshot {
  path: string;
  revision: string;
  values: SettingsForm;
  globalProviders?: string[];
  policies?: Record<string, string>;
}

interface Review {
  changes: SettingsChange[];
  removedProviders: string[];
  token: string;
  afterSave?: () => void;
}

export function SettingsWorkspace({
  id,
  projectName,
  initialSection = "general",
  theme,
  setTheme,
  setDirty,
  draftHandle,
  guard,
  onSaved,
  refresh,
}: {
  id: string;
  projectName?: string;
  initialSection?: "general" | "export";
  theme: boolean;
  setTheme: (dark: boolean) => void;
  setDirty: (dirty: boolean) => void;
  draftHandle: Ref<DraftHandle>;
  guard: (action: () => void) => void;
  onSaved: () => void;
  refresh: number;
}) {
  const [section, setSection] = useState<SettingsForm["section"] | "export">(
    initialSection,
  );
  const url =
    section === "export" ? undefined : api("settings/form", id, { section });
  const resource = useResource<Snapshot>(url, refresh);
  const [draft, setDraft] = useState<{
    base: Snapshot;
    values: SettingsForm;
  }>();
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const reviewing = useRef<AbortController>(null);
  const snapshot = draft?.base ?? resource.data;
  const values = draft?.values ?? snapshot?.values;

  function discard() {
    reviewing.current?.abort();
    reviewing.current = null;
    setBusy(false);
    setReview(undefined);
    setDraft(undefined);
    setDirty(false);
    setError("");
    setStale(false);
  }

  function change(next: SettingsForm) {
    if (!snapshot || busy) return;
    const changed = JSON.stringify(snapshot.values) !== JSON.stringify(next);
    setDraft(changed ? { base: snapshot, values: next } : undefined);
    setDirty(changed);
    setError("");
  }

  function report(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    setError(message);
    setStale(message.startsWith("Configuration changed."));
  }

  async function reviewDraft(afterSave?: () => void) {
    if (!url || !draft || busy || !form.current?.reportValidity()) return;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    reviewing.current = controller;
    try {
      const result = await contextRequest<Review>(url, {
        ...json("POST", {
          revision: draft.base.revision,
          values: draft.values,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.changes.length) setReview({ ...result, afterSave });
      else {
        discard();
        afterSave?.();
      }
    } catch (error) {
      if (!controller.signal.aborted) report(error);
    } finally {
      if (reviewing.current === controller) {
        reviewing.current = null;
        setBusy(false);
      }
    }
  }

  useImperativeHandle(draftHandle, () => ({ review: reviewDraft, discard }));

  async function save() {
    if (!url || !draft || !review || busy) return;
    setBusy(true);
    setError("");
    try {
      await contextRequest(url, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "If-Match": review.token,
        },
        body: JSON.stringify({
          revision: draft.base.revision,
          values: draft.values,
        }),
      });
      discard();
      toast.add({ title: "Configuration saved", type: "success" });
      onSaved();
      review.afterSave?.();
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tabs
      value={section}
      className="w-full max-w-4xl gap-4"
      onValueChange={(next) => {
        if (
          !busy &&
          (next === "general" || next === "ai" || (id && next === "export"))
        )
          guard(() => {
            discard();
            setSection(next);
          });
      }}
    >
      <TabsList variant="line" className="max-w-full">
        <TabsTrigger value="general">
          <SlidersHorizontal data-icon="inline-start" />
          General
        </TabsTrigger>
        <TabsTrigger value="ai">
          <Sparkles data-icon="inline-start" />
          AI Providers
        </TabsTrigger>
        {id && (
          <TabsTrigger value="export">
            <Download data-icon="inline-start" />
            Export
          </TabsTrigger>
        )}
      </TabsList>
      <TabsContent value={section} className="flex min-w-0 flex-col gap-4">
        {section === "export" && id && (
          <ProjectArchive id={id} projectName={projectName ?? "this project"} />
        )}
        {section === "general" && !id && (
          <SettingsPanel
            title="Appearance"
            description="Choose a theme for this browser."
          >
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
          </SettingsPanel>
        )}
        {resource.error && !draft && (
          <InlineError>{resource.error}</InlineError>
        )}
        {section !== "export" && !values && !resource.error && (
          <p role="status" className="text-muted-foreground">
            Loading settings…
          </p>
        )}
        {values && (
          <form
            ref={form}
            onSubmit={(event) => {
              event.preventDefault();
              void reviewDraft();
            }}
          >
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
              {values.section === "general" ? (
                <GeneralSettingsFields
                  value={values}
                  project={!!id}
                  onChange={change}
                />
              ) : (
                <AiSettingsFields
                  value={values}
                  project={!!id}
                  globalProviders={snapshot?.globalProviders ?? []}
                  policies={snapshot?.policies ?? {}}
                  onChange={change}
                />
              )}
            </fieldset>
            <div className="mt-4 flex flex-col gap-3 border-t py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <code
                className="min-w-0 break-all text-xs text-muted-foreground"
                title="Configuration file"
              >
                {snapshot?.path}
              </code>
              <div className="flex flex-wrap gap-2">
                {draft && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      discard();
                      if (stale) onSaved();
                    }}
                  >
                    {stale ? "Discard and reload" : "Cancel"}
                  </Button>
                )}
                <Button type="submit" disabled={!draft || busy || stale}>
                  {busy && !review && <Spinner data-icon="inline-start" />}
                  Review changes
                </Button>
              </div>
              {!review && error && (
                <div className="basis-full">
                  <InlineError>{error}</InlineError>
                </div>
              )}
            </div>
          </form>
        )}
        {section === "ai" && id && (
          <ProviderSettings key={id} id={id} refresh={refresh} />
        )}
      </TabsContent>
      <AlertDialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !busy) setReview(undefined);
        }}
      >
        <AlertDialogContent className="max-w-[calc(100%-2rem)]! sm:max-w-2xl!">
          <AlertDialogHeader>
            <AlertDialogTitle>Review configuration</AlertDialogTitle>
            <AlertDialogDescription>
              Confirm the changes before saving.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div
            className="max-h-[55dvh] overflow-auto"
            role="region"
            tabIndex={0}
            aria-label="Configuration diff"
          >
            <dl className="divide-y rounded-lg border">
              {review?.changes.map(({ field, before, after }) => (
                <div className="p-3" key={field}>
                  <dt className="break-words text-sm font-medium">{field}</dt>
                  <dd className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <div className="min-w-0 break-words rounded-md bg-muted p-2">
                      <span className="block text-xs text-muted-foreground">
                        Before
                      </span>
                      {before}
                    </div>
                    <div className="min-w-0 break-words rounded-md bg-secondary p-2">
                      <span className="block text-xs text-muted-foreground">
                        After
                      </span>
                      {after}
                    </div>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {!!review?.removedProviders.length && (
            <p className="text-sm text-muted-foreground">
              Projects using {review.removedProviders.join(", ")} will need to
              select another provider.
            </p>
          )}
          {error && <InlineError>{error}</InlineError>}
          <AlertDialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              Back to settings
            </Button>
            <Button disabled={busy || stale} onClick={save}>
              {busy && <Spinner data-icon="inline-start" />}Save Configuration
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}
