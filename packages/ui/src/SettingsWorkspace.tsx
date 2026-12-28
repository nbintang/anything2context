import { renderDiff } from "@anything2context/core/diff";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { Shield, SlidersHorizontal, Sparkles } from "lucide-react";
import type {
  AiSettingsForm,
  SettingsChange,
  SettingsForm,
} from "@anything2context/core";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { contextRequest } from "@/context-api";
import { ProviderSettings } from "@/ProviderSettings";
import { BackupWorkspace } from "@/BackupWorkspace";
import { DashboardSecurity } from "@/DashboardSecurity";
import {
  AiSettingsFields,
  GeneralSettingsFields,
  SettingsPanel,
} from "@/SettingsFields";
import { InlineError } from "@/WorkspaceDialogs";
import type { WorkspaceData } from "@/WorkspacePages";
import { api, json, useResource, type DraftContinuation, type DraftHandle, type SettingsTab } from "@/workspace";

interface Snapshot {
  path: string;
  revision: string;
  values: SettingsForm;
  globalDefaults?: Pick<AiSettingsForm, "policy" | "provider" | "model">;
  globalProviders?: string[];
  policies?: Record<string, string>;
}

interface Review {
  changes: SettingsChange[];
  removedProviders: string[];
  before: string;
  after: string;
  token: string;
  continuation?: DraftContinuation;
}

function ContextProfileSettings({
  id,
  refresh,
  onSaved,
}: {
  id: string;
  refresh: number;
  onSaved: () => void;
}) {
  const url = api("profile", id);
  const { data, error: loadError } = useResource<
    Pick<WorkspaceData, "profile" | "blocks"> & { profiles: string[] }
  >(url, refresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(profile: string) {
    setBusy(true);
    setError("");
    try {
      await contextRequest(url, json("PUT", { profile }));
      onSaved();
      toast.add({ title: "Active profile updated", type: "success" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPanel
      title="Context profile"
      description="Choose which tagged documents are included when project context is assembled."
    >
      {loadError ? (
        <InlineError>{loadError}</InlineError>
      ) : !data ? (
        <Spinner aria-label="Loading context profile" />
      ) : (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="context-profile" className="sr-only">
              Context profile
            </FieldLabel>
            <NativeSelect
              id="context-profile"
              aria-describedby="context-profile-description"
              disabled={busy}
              value={data.profile}
              onChange={(event) => void save(event.target.value)}
            >
              {data.profiles.map((profile) => (
                <NativeSelectOption key={profile} value={profile}>
                  {profile.replaceAll("-", " ")}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription id="context-profile-description">
              Applies to this worktree. Documents without a profile appear in
              every profile.
            </FieldDescription>
          </Field>
          {error && <InlineError>{error}</InlineError>}
          {data.blocks
            .filter((block) => !block.pin.endsWith("@" + block.latest))
            .map((block) => (
              <p
                key={block.source + block.pin}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                <code className="break-all">{block.pin}</code>
                <Badge variant="secondary">{block.latest} available</Badge>
              </p>
            ))}
        </FieldGroup>
      )}
    </SettingsPanel>
  );
}

export function SettingsWorkspace({
  id,
  section,
  onSectionChange,
  theme,
  setTheme,
  setDirty,
  draftHandle,
  onSaved,
  refresh,
}: {
  id: string;
  section: SettingsTab;
  onSectionChange: (section: SettingsTab) => void;
  theme: boolean;
  setTheme: (dark: boolean) => void;
  setDirty: (dirty: boolean) => void;
  draftHandle: Ref<DraftHandle>;
  onSaved: () => void;
  refresh: number;
}) {
  const url =
    section === "general" || section === "ai" ? api("settings/form", id, { section }) : undefined;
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

  function closeReview() {
    review?.continuation?.cancelled();
    setReview(undefined);
  }

  async function reviewDraft(continuation?: DraftContinuation) {
    if (!url || !draft || busy || !form.current?.reportValidity()) {
      continuation?.cancelled();
      return;
    }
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
      if (result.changes.length) setReview({ ...result, continuation });
      else {
        discard();
        continuation?.saved();
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        report(error);
        continuation?.cancelled();
      }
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
      review.continuation?.saved();
    } catch (error) {
      report(error);
      review.continuation?.cancelled();
      setReview({ ...review, continuation: undefined });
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
          (next === "general" || next === "ai" || next === "backup" || (!id && next === "security"))
        )
          onSectionChange(next as SettingsTab);
      }}
    >
      <TabsList variant="line" className="max-w-full overflow-x-auto">
        <TabsTrigger value="general">
          <SlidersHorizontal data-icon="inline-start" />
          General
        </TabsTrigger>
        <TabsTrigger value="ai">
          <Sparkles data-icon="inline-start" />
          AI Providers
        </TabsTrigger>
        <TabsTrigger value="backup">Backup &amp; Restore</TabsTrigger>
        {!id && (
          <TabsTrigger value="security">
            <Shield data-icon="inline-start" />
            Privacy &amp; Security
          </TabsTrigger>
        )}
      </TabsList>
      <TabsContent value={section} className="flex min-w-0 flex-col gap-4">
        {section === "backup" && <BackupWorkspace id={id} onSaved={onSaved} refresh={refresh} />}
        {section === "security" && <DashboardSecurity />}
        {section === "general" && id && (
          <ContextProfileSettings id={id} refresh={refresh} onSaved={onSaved} />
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
        {url && !values && !resource.error && (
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
                  globalDefaults={snapshot?.globalDefaults}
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
        {section === "ai" && (
          <ProviderSettings
            key={id}
            id={id}
            refresh={refresh}
            globalProviders={
              snapshot?.values.section === "ai"
                ? Object.keys(snapshot.values.providers ?? {})
                : undefined
            }
            defaultProvider={
              snapshot?.values.section === "ai"
                ? snapshot.values.provider
                : undefined
            }
          />
        )}
      </TabsContent>
      <AlertDialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !busy) closeReview();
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
            {review && (
              <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg border p-3 text-xs">
                {renderDiff(review.before, review.after)}
              </pre>
            )}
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
              onClick={closeReview}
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
