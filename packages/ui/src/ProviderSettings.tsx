import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { contextRequest } from "./context-api";
import { SettingsPanel } from "./SettingsFields";
import { InlineError } from "./WorkspaceDialogs";
import { api, json, useResource } from "./workspace";

interface History {
  enabled: boolean;
  entries: {
    requestId: string;
    model: string;
    status: string;
    timestamp: number;
  }[];
}
export function ProviderSettings({
  id,
  refresh,
  globalProviders = [],
  defaultProvider,
}: {
  id: string;
  refresh: number;
  globalProviders?: string[];
  defaultProvider?: string;
}) {
  const [selectedProvider, setSelectedProvider] = useState("");
  const [version, setVersion] = useState(0);
  const [keyVersion, setKeyVersion] = useState(0);
  const [keyDraft, setKeyDraft] = useState<{ target: string; value: string }>();
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [keyNotice, setKeyNotice] = useState("");
  const provider = globalProviders.includes(selectedProvider)
    ? selectedProvider
    : (defaultProvider ?? globalProviders[0]);
  const query: Record<string, string> = !id && provider ? { provider } : {};
  const config = useResource<{
    enabled: boolean;
    disabledReason?: string;
    endpoint?: string;
    providerId?: string;
    model?: string;
    hasProjectKey: boolean;
    hasGlobalKey: boolean;
    keySource?: "project" | "global" | "environment";
  }>(api("ai/settings", id, query), refresh + keyVersion);
  const keyTarget = config.data?.endpoint
    ? JSON.stringify([config.data.providerId, config.data.endpoint])
    : undefined;
  const key = keyTarget && keyDraft?.target === keyTarget ? keyDraft.value : "";
  const history = useResource<History>(
    id ? api("ai/history", id) : undefined,
    version,
  );
  const hasSavedKey = id
    ? config.data?.hasProjectKey
    : config.data?.hasGlobalKey;
  const keyScope = id ? "Project" : "Global";
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function manageKey(remove = false) {
    if (keyBusy || (!remove && (!key.trim() || !config.data?.endpoint))) return;
    setKeyBusy(true);
    setKeyError("");
    setKeyNotice("");
    try {
      await contextRequest(
        api("ai/credential", id, query),
        remove
          ? { method: "DELETE" }
          : json("PUT", {
              apiKey: key.trim(),
              provider: config.data?.providerId,
              endpoint: config.data?.endpoint,
            }),
      );
      setKeyDraft(undefined);
      setKeyVersion((current) => current + 1);
      setKeyNotice(
        remove ? `${keyScope} API key removed.` : `${keyScope} API key saved.`,
      );
    } catch (error) {
      setKeyError(
        error instanceof Error
          ? error.message
          : "Could not update the API key.",
      );
    } finally {
      setKeyBusy(false);
    }
  }
  async function action(route: string, options: RequestInit) {
    setBusy(true);
    setResult("");
    try {
      const data = await contextRequest<{ models?: string[] }>(route, options);
      setResult(
        data.models
          ? "Model listing verified. Generation and streaming capabilities unknown. Models: " +
              data.models.join(", ")
          : "",
      );
      setVersion((n) => n + 1);
    } catch (e) {
      setResult(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  const credentialPanel = (
    <SettingsPanel
      title={`${keyScope} API key`}
      description={
        id
          ? "This project inherits the Global key for its provider. Save a key here to override it."
          : "Save a key for a provider. Projects using that provider inherit the key."
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void manageKey();
        }}
      >
        <FieldGroup className="gap-3">
          {!id && (
            <Field>
              <FieldLabel htmlFor="ai-key-provider">
                API key provider
              </FieldLabel>
              <NativeSelect
                id="ai-key-provider"
                value={provider ?? ""}
                disabled={keyBusy || !globalProviders.length}
                onChange={(event) => {
                  setSelectedProvider(event.target.value);
                  setKeyDraft(undefined);
                  setKeyError("");
                  setKeyNotice("");
                }}
              >
                {!provider && (
                  <NativeSelectOption value="">
                    No saved providers
                  </NativeSelectOption>
                )}
                {globalProviders.map((name) => (
                  <NativeSelectOption key={name} value={name}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="ai-key">API key</FieldLabel>
            <Input
              id="ai-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={4096}
              disabled={keyBusy || !config.data?.endpoint}
              value={key}
              onChange={(event) => {
                if (keyTarget)
                  setKeyDraft({ target: keyTarget, value: event.target.value });
              }}
              aria-describedby="ai-key-status"
            />
            <FieldDescription id="ai-key-status">
              {!config.data?.endpoint
                ? "Save a provider to enter a key."
                : config.data.keySource === "project"
                  ? "Using project API key override."
                  : config.data.keySource === "global"
                    ? id
                      ? "Inheriting the Global API key."
                      : "Using the saved Global API key."
                    : config.data.keySource === "environment"
                      ? "Using the provider’s environment credential."
                      : "No API key configured for this endpoint."}
            </FieldDescription>
            {hasSavedKey &&
              config.data?.keySource !== (id ? "project" : "global") && (
                <FieldDescription>
                  The saved key belongs to another provider or endpoint.
                </FieldDescription>
              )}
            {config.data?.endpoint && (
              <code className="break-all text-xs text-muted-foreground">
                {config.data.endpoint}
              </code>
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={keyBusy || !key.trim() || !config.data?.endpoint}
            >
              Save API key
            </Button>
            {hasSavedKey && (
              <Button
                type="button"
                variant="outline"
                disabled={keyBusy}
                onClick={() => void manageKey(true)}
              >
                {id ? "Remove API key override" : "Remove API key"}
              </Button>
            )}
          </div>
          {(keyError || config.error) && (
            <InlineError>{keyError || config.error}</InlineError>
          )}
          {keyNotice && (
            <p role="status" className="text-sm text-muted-foreground">
              {keyNotice}
            </p>
          )}
        </FieldGroup>
      </form>
    </SettingsPanel>
  );
  if (!id) return credentialPanel;

  return (
    <>
      {credentialPanel}
      <SettingsPanel
        title="Active connection"
        description="Check model access for the saved project settings."
      >
        <div className="flex min-w-0 flex-col items-start gap-3">
          {!config.data && !config.error && (
            <Spinner aria-label="Loading connection" />
          )}
          {config.data && (
            <>
              <Badge variant={config.data.enabled ? "secondary" : "outline"}>
                {config.data.enabled ? "AI enabled" : "AI disabled"}
              </Badge>
              {config.data.disabledReason && (
                <p className="text-sm text-muted-foreground">{config.data.disabledReason}</p>
              )}
              {config.data.endpoint && (
                <p className="break-all text-sm">
                  {[config.data.endpoint, config.data.model]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </>
          )}
          <Button
            variant="outline"
            disabled={busy || keyBusy || !config.data?.enabled}
            onClick={() =>
              void action(api("ai/models", id), { method: "POST" })
            }
          >
            Test connection and list models
          </Button>
          <p
            role="status"
            className="max-w-full break-words text-sm text-muted-foreground"
          >
            {result}
          </p>
        </div>
      </SettingsPanel>
      <SettingsPanel
        title="Request history"
        description="Manage the local record of AI requests."
      >
        {history.error && <InlineError>{history.error}</InlineError>}
        {!history.data && !history.error && (
          <Spinner aria-label="Loading history" />
        )}
        {history.data && (
          <div className="flex flex-col items-start gap-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void action(
                  api("ai/history", id),
                  json("PUT", { enabled: !history.data?.enabled }),
                )
              }
            >
              {history.data.enabled ? "Disable" : "Enable"} history
            </Button>
            {history.data.entries
              .slice()
              .reverse()
              .map((row) => (
                <div
                  key={row.requestId}
                  className="flex w-full flex-wrap items-center justify-between gap-2 border-b pb-2"
                >
                  <span className="min-w-0 break-words">
                    {new Date(row.timestamp).toLocaleString()} · {row.model} ·{" "}
                    {row.status}
                  </span>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void action(
                        api("ai/history", id, { requestId: row.requestId }),
                        { method: "DELETE" },
                      )
                    }
                  >
                    Delete entry
                  </Button>
                </div>
              ))}
            {!!history.data.entries.length && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void action(api("ai/history", id), { method: "DELETE" })
                }
              >
                Clear history
              </Button>
            )}
          </div>
        )}
      </SettingsPanel>
    </>
  );
}
