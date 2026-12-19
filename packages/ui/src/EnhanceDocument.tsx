import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { Sparkles } from "lucide-react";
import { contextRequest } from "./context-api";
import { api } from "./workspace";

interface Preview {
  token: string;
  path: string;
  endpoint: string;
  exclusions: string[];
  estimatedTokens: number;
  payload: { model: string; messages: { role: string; content: string }[] };
}
type Action = "preview" | "send" | "apply" | "cancel";

export function EnhanceDocument({
  projectId,
  path,
  revision,
  selection,
  onSaved,
}: {
  projectId: string;
  path: string;
  revision: string;
  selection?: { start: number; end: number };
  onSaved: () => void;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [diff, setDiff] = useState<string>();
  const [pending, setPending] = useState<Action>();
  const busy = pending !== undefined;
  const [error, setError] = useState("");
  const epoch = useRef(0);
  async function act(method: Action) {
    const generation = ++epoch.current;
    const route =
      method === "preview" ? "ai/preflight" : "ai/proposal/" + preview?.token;
    setPending(method);
    setError("");
    try {
      const options = {
        method:
          method === "apply" ? "PUT" : method === "cancel" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json", "If-Match": revision },
        body:
          method === "preview" ? JSON.stringify(selection ?? {}) : undefined,
      };
      const url = api(route, projectId, { path });
      if (method === "cancel") {
        const response = await fetch(url, options);
        if (!response.ok && response.status !== 412)
          throw new Error("Cancellation failed.");
        setPreview(undefined);
        setDiff(undefined);
      } else if (method === "preview")
        setPreview(await contextRequest<Preview>(url, options));
      else if (method === "send") {
        const result = await contextRequest<{ diff: string }>(url, options);
        if (generation === epoch.current) setDiff(result.diff);
      } else {
        await contextRequest(url, options);
        toast.add({ title: "Enhanced document saved", type: "success" });
        onSaved();
      }
    } catch (e) {
      if (generation === epoch.current) {
        setError(e instanceof Error ? e.message : "Request failed.");
        setPreview(undefined);
        setDiff(undefined);
      }
    } finally {
      if (generation === epoch.current) setPending(undefined);
    }
  }
  return (
    <section aria-label="AI enhancement" className="contents">
      {!preview && (
        <Button
          className="order-first"
          variant="outline"
          disabled={busy}
          onClick={() => void act("preview")}
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Sparkles data-icon="inline-start" />
          )}
          {selection ? "Enhance selection" : "Enhance document"}
        </Button>
      )}
      {preview && (
        <div className="min-w-0 basis-full overflow-hidden rounded-xl border bg-card">
          <header className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="font-semibold">
                {diff === undefined
                  ? "Review AI request"
                  : "Review proposed changes"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {diff === undefined
                  ? "Check the text below. Approve and send submits it to the provider."
                  : "Apply the proposal to save it to this document."}
              </p>
            </div>
            <Badge
              variant="secondary"
              className="max-w-full break-all whitespace-normal"
            >
              {preview.payload.model}
            </Badge>
          </header>
          <div className="flex flex-col gap-3 p-4">
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">Provider</dt>
                <dd className="break-all font-mono">{preview.endpoint}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">Document</dt>
                <dd className="break-all font-mono">{preview.path}</dd>
              </div>
            </dl>
            {diff === undefined ? (
              <>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <li>{preview.estimatedTokens} estimated tokens</li>
                  <li>Cost unavailable</li>
                  <li>Secret scan passed</li>
                  <li>Excluded: {preview.exclusions.join(", ")}</li>
                </ul>
                <div
                  className="max-h-72 divide-y overflow-auto rounded-lg border bg-muted/40"
                  tabIndex={0}
                  aria-label="Outgoing messages"
                  role="region"
                >
                  {preview.payload.messages.map((message, index) => (
                    <div key={index} className="p-3">
                      <h3 className="mb-1 text-xs font-medium">
                        {message.role === "system"
                          ? "Instructions"
                          : message.role === "user"
                            ? "Document excerpt"
                            : message.role}
                      </h3>
                      <pre className="break-words whitespace-pre-wrap font-mono text-xs">
                        {message.content}
                      </pre>
                    </div>
                  ))}
                </div>
              </>
            ) : diff ? (
              <pre
                tabIndex={0}
                aria-label="Proposed diff"
                className="max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs"
              >
                {diff}
              </pre>
            ) : (
              <p role="status" className="text-sm">
                The provider returned identical text.
              </p>
            )}
            {pending && (
              <p role="status" className="text-sm text-muted-foreground">
                {pending === "send"
                  ? "Waiting for the provider. You can cancel this request."
                  : pending === "apply"
                    ? "Saving reviewed changes…"
                    : "Cancelling request…"}
              </p>
            )}
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t bg-muted/30 px-4 py-3">
            <Button
              variant="outline"
              disabled={busy && pending !== "send"}
              onClick={() => void act("cancel")}
            >
              {diff === "" ? "Close" : "Cancel"}
            </Button>
            {diff !== "" && (
              <Button
                disabled={busy}
                onClick={() => void act(diff === undefined ? "send" : "apply")}
              >
                {busy && <Spinner data-icon="inline-start" />}
                {diff === undefined
                  ? "Approve and send"
                  : "Apply reviewed changes"}
              </Button>
            )}
          </footer>
        </div>
      )}
      {error && (
        <Alert variant="destructive" className="basis-full">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  );
}
