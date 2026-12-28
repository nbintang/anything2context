import { SkillFolderBrowser } from "@/SkillFolderBrowser";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { contextRequest } from "@/context-api";
import { SkillPackageBrowser } from "@/SkillPackageBrowser";
import { api, json, managedApi } from "@/workspace";
import type {
  AgentInventory,
  DetectedPackage,
  LocalSource,
} from "@/AgentSources";

export function ManageAgentSources({
  inventory,
  close,
  rescan,
}: {
  inventory?: AgentInventory;
  close: () => void;
  rescan: (id?: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<{
    id?: string;
    name: string;
    path: string;
    agentIds: string[];
    enabled: boolean;
  }>();
  const [folders, setFolders] = useState<{
    directory: string;
    parent: string;
    children: string[];
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(body: unknown) {
    await contextRequest(
      managedApi("/agent-sources/configuration"),
      json("POST", body),
    );
    setDraft(undefined);
    setFolders(undefined);
    await rescan();
  }
  async function browse(path: string) {
    const data = await contextRequest<NonNullable<typeof folders>>(
      api("project-directories", "", { path }),
    );
    setFolders(data);
    setDraft((entry) => entry && { ...entry, path: data.directory });
  }
  function edit(source?: LocalSource) {
    setDraft(source ?? { name: "", path: "", enabled: true, agentIds: [] });
    setFolders(undefined);
    setError("");
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {draft
              ? draft.id
                ? "Edit Local Source"
                : "Add Local Source"
              : "Manage Sources"}
          </DialogTitle>
          <DialogDescription>
            Choose which local skills directories Anything2Context can scan. Removing
            a source leaves its files in place.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {draft ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => save({ id: draft.id, source: draft }));
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="local-source-name">Source name</FieldLabel>
                <Input
                  id="local-source-name"
                  required
                  maxLength={100}
                  value={draft.name}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="local-source-path">Directory</FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    id="local-source-path"
                    required
                    value={draft.path}
                    disabled={busy}
                    onChange={(event) =>
                      setDraft({ ...draft, path: event.target.value })
                    }
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => browse(draft.path))}
                    >
                      Browse Folders
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
                {folders && (
                  <SkillFolderBrowser
                    folders={folders}
                    busy={busy}
                    browse={(path) => void run(() => browse(path))}
                  />
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="local-source-agent">
                  Associated agent
                </FieldLabel>
                <SkillFilterSelect
                  id="local-source-agent"
                  disabled={busy}
                  value={draft.agentIds[0] ?? ""}
                  onChange={(value) =>
                    setDraft({ ...draft, agentIds: value ? [value] : [] })
                  }
                  items={[
                    { value: "", label: "None" },
                    ...(inventory?.agents ?? [])
                      .filter((agent) => agent.id !== "shared")
                      .map(({ id, name }) => ({ value: id, label: name })),
                  ]}
                />
              </Field>
              <Field orientation="horizontal">
                <Checkbox
                  id="local-source-enabled"
                  disabled={busy}
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
                />
                <FieldLabel htmlFor="local-source-enabled">Enabled</FieldLabel>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {draft.id ? "Save Source" : "Add Source"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <ul className="flex flex-col divide-y">
              {inventory?.sources.map((source) => (
                <li
                  className="flex flex-col gap-2 py-3 text-sm"
                  key={source.id}
                >
                  <strong>{source.name}</strong>
                  <code className="break-all text-xs">{source.path}</code>
                  <p>
                    {source.enabled ? source.status : "Disabled"} ·{" "}
                    {source.method} · {source.count} packages
                  </p>
                  {inventory.agents
                    .filter((agent) => source.agentIds.includes(agent.id))
                    .map((agent) => (
                      <p
                        key={agent.id}
                        className="break-all text-muted-foreground"
                      >
                        {agent.name} · {agent.status}
                        {agent.executable && " · " + agent.executable}
                      </p>
                    ))}
                  {source.diagnostics.map(({ message }, index) => (
                    <p key={index} className="break-words text-destructive">
                      {message}
                    </p>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <ButtonGroup aria-label={source.name + " scan controls"}>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            save({ id: source.id, enabled: !source.enabled }),
                          )
                        }
                      >
                        {source.enabled ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !source.enabled}
                        onClick={() => void run(() => rescan(source.id))}
                      >
                        Rescan Source
                      </Button>
                    </ButtonGroup>
                    {source.method === "custom" && (
                      <ButtonGroup aria-label={source.name + " configuration"}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => edit(source)}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              save({ id: source.id, remove: true }),
                            )
                          }
                        >
                          Remove Reference
                        </Button>
                      </ButtonGroup>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={close}>
                Close
              </Button>
              <Button disabled={busy} onClick={() => edit()}>
                Add Local Source
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function AgentPackagePreview({
  item,
  close,
  review,
  view,
}: {
  item: DetectedPackage;
  close: () => void;
  review?: () => void;
  view?: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription className="break-all">
            {item.sourceName} · {item.importStatus}
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="files">
          <TabsList aria-label="Package preview">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
            <TabsTrigger value="source">Source</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <p className="break-words pt-3 text-sm">
              {item.description || "No description available."}
            </p>
          </TabsContent>
          <TabsContent value="files">
            <SkillPackageBrowser
              urlFor={(file) => managedApi("/agent-sources/package", { id: item.id, file, view: "resource" })}
            />
          </TabsContent>
          <TabsContent value="source">
            <p className="break-all pt-3 font-mono text-xs">{item.path}</p>
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Close
          </Button>
          {view && <Button onClick={view}>View in My Skills</Button>}
          {review && <Button onClick={review}>Review Import</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
