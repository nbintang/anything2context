import { useState } from "react";
import { Button } from "@/components/ui/button";
import { contextRequest } from "./context-api";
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
  const config = useResource<{
    enabled: boolean;
    endpoint?: string;
    model?: string;
  }>(api("ai/settings", id), refresh);
  const history = useResource<History>(api("ai/history", id), version);
  const [result, setResult] = useState("");
  async function action(route: string, options: RequestInit) {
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
    }
  }
  return (
    <section className="flex flex-col gap-2">
      <h2>AI provider</h2>
      <p>
        {config.error ??
          (config.data?.enabled
            ? [config.data.endpoint, config.data.model]
                .filter(Boolean)
                .join(" · ")
            : "AI disabled")}
      </p>
      <Button
        variant="outline"
        disabled={!config.data?.enabled}
        onClick={() => void action(api("ai/models", id), { method: "POST" })}
      >
        Test connection and list models
      </Button>
      <p role="status">{result}</p>
      <h3>Request history</h3>
      {history.error && <p role="alert">{history.error}</p>}
      {history.data && (
        <>
          <Button
            variant="outline"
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
              <div key={row.requestId}>
                {new Date(row.timestamp).toLocaleString()} · {row.model} ·{" "}
                {row.status}{" "}
                <Button
                  variant="ghost"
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
              onClick={() =>
                void action(api("ai/history", id), { method: "DELETE" })
              }
            >
              Clear history
            </Button>
          )}
        </>
      )}
    </section>
  );
}
