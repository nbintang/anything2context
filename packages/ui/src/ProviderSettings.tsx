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
}: {
  id: string;
  refresh: number;
}) {
  const [version, setVersion] = useState(0);
  const [keyVersion, setKeyVersion] = useState(0);
  const [key, setKey] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [keyNotice, setKeyNotice] = useState("");
  const config = useResource<{
    enabled: boolean;
    endpoint?: string;
    providerId?: string;
    model?: string;
    hasProjectKey: boolean;
    projectKeyActive: boolean;
  }>(api("ai/settings", id), refresh + keyVersion);
  const history = useResource<History>(api("ai/history", id), version);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function manageKey(remove = false) {
    if (keyBusy || (!remove && (!key.trim() || !config.data?.endpoint))) return;
    setKeyBusy(true);
    setKeyError("");
    setKeyNotice("");
    try {
      await contextRequest(
        api("ai/credential", id),
        remove
          ? { method: "DELETE" }
          : json("PUT", {
              apiKey: key.trim(),
              provider: config.data?.providerId,
              endpoint: config.data?.endpoint,
            }),
      );
      setKey("");
      setKeyVersion((current) => current + 1);
      setKeyNotice(
        remove ? "Project API key removed." : "Project API key saved.",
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
  return (
    <>
      <SettingsPanel
        title="Project API key"
        description="Save a key for this project and its current provider endpoint."
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void manageKey();
          }}
        >
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="project-ai-key">API key</FieldLabel>
              <Input
                id="project-ai-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                maxLength={4096}
                disabled={keyBusy || !config.data?.endpoint}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                aria-describedby="project-ai-key-status"
              />
              <FieldDescription id="project-ai-key-status">
                {!config.data?.endpoint
                  ? "Save a provider selection to enter a key."
                  : config.data.projectKeyActive
                    ? "A key is saved for this endpoint. Enter a new key to replace it."
                    : config.data.hasProjectKey
                      ? "The saved key belongs to another endpoint. Enter a key for the current endpoint."
                      : "The key is stored in the Contextant home directory."}
              </FieldDescription>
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
              {config.data?.hasProjectKey && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={keyBusy}
                  onClick={() => void manageKey(true)}
                >
                  Remove API key
                </Button>
              )}
            </div>
            {keyError && <InlineError>{keyError}</InlineError>}
            {keyNotice && (
              <p role="status" className="text-sm text-muted-foreground">
                {keyNotice}
              </p>
            )}
          </FieldGroup>
        </form>
      </SettingsPanel>
      <SettingsPanel
        title="Active connection"
        description="Check model access for the saved project settings."
      >
        <div className="flex min-w-0 flex-col items-start gap-3">
          {config.error && <InlineError>{config.error}</InlineError>}
          {!config.data && !config.error && (
            <Spinner aria-label="Loading connection" />
          )}
          {config.data && (
            <>
              <Badge variant={config.data.enabled ? "secondary" : "outline"}>
                {config.data.enabled ? "AI enabled" : "AI disabled"}
              </Badge>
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
