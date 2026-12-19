import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  async function act(method: "preview" | "send" | "apply" | "cancel") {
    const generation = ++epoch.current;
    const route =
      method === "preview" ? "ai/preflight" : "ai/proposal/" + preview?.token;
    setBusy(true);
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
        onSaved();
      }
    } catch (e) {
      if (generation === epoch.current) {
        setError(e instanceof Error ? e.message : "Request failed.");
        setPreview(undefined);
        setDiff(undefined);
      }
    } finally {
      if (generation === epoch.current) setBusy(false);
    }
  }
  return (
    <section aria-label="AI enhancement">
      {!preview && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void act("preview")}
        >
          {selection ? "Enhance selection" : "Enhance document"}
        </Button>
      )}
      {preview && (
        <>
          <p>
            {preview.endpoint} · {preview.payload.model} · {preview.path}
          </p>
          <p>
            {preview.estimatedTokens} estimated tokens · Cost unavailable ·
            Secret scan passed · Excluded: {preview.exclusions.join(", ")}
          </p>
          <pre
            tabIndex={0}
            className="max-h-64 overflow-auto whitespace-pre-wrap"
          >
            {diff ??
              preview.payload.messages.map((m) => m.content).join("\n\n")}
          </pre>
          <Button
            disabled={busy}
            onClick={() => void act(diff === undefined ? "send" : "apply")}
          >
            {diff === undefined ? "Approve and send" : "Apply reviewed changes"}
          </Button>
          <Button variant="outline" onClick={() => void act("cancel")}>
            Cancel
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
