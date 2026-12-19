import { useState } from "react";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { FolderSearch } from "lucide-react";
import { contextRequest } from "./context-api";

type Finding = {
  path: string;
  digest: string;
  status: string;
  decision?: string;
};
export function BuilderWizard({
  url,
  revision,
  onDraft,
}: {
  url: string;
  revision: string;
  onDraft: (body: string) => void;
}) {
  const [review, setReview] = useState<{
    fingerprint: string;
    exists: boolean;
    conflict: boolean;
    findings: Finding[];
  }>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: string, path?: string) {
    setBusy(true);
    setError("");
    const opts = {
      method: "POST",
      headers: { "content-type": "application/json", "if-match": revision },
      body: JSON.stringify({ action, path, fingerprint: review?.fingerprint }),
    };
    try {
      if (action === "review") setReview(await contextRequest(url, opts));
      else {
        const result = await contextRequest<{ body: string }>(url, opts);
        const context = Object.entries(answers)
          .filter(([, value]) => value.trim())
          .map(([label, value]) => "- " + label + ": " + value.trim())
          .join("\n");
        onDraft(
          !review?.exists && context
            ? result.body.replace(
                "### Project brief\n\n### Active context",
                () =>
                  "### Project brief\n\n" + context + "\n\n### Active context",
              )
            : result.body,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Context Builder Wizard" className="contents">
      <Button
        className="order-first"
        variant="outline"
        disabled={busy}
        onClick={() => void run("review")}
      >
        {busy && !review ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <FolderSearch data-icon="inline-start" />
        )}
        Review repository evidence
      </Button>
      {review && (
        <div className="min-w-0 basis-full overflow-hidden rounded-xl border bg-card">
          <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
            <div>
              <h2 className="font-semibold">Repository evidence</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Review local files before drafting a Memory Bank update.
              </p>
            </div>
            <Badge variant="secondary">
              {review.findings.length}{" "}
              {review.findings.length === 1 ? "file" : "files"}
            </Badge>
          </header>
          <div className="flex flex-col gap-4 p-4">
            {review.conflict && (
              <Alert variant="destructive">
                <AlertDescription>
                  Conflicting evidence block. Resolve the conflict in Markdown
                  before updating.
                </AlertDescription>
              </Alert>
            )}
            {review.findings.length ? (
              <ul className="divide-y rounded-lg border bg-muted/30">
                {review.findings.map((f) => (
                  <li key={f.path} className="flex flex-col gap-2 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="min-w-0 break-all text-xs">
                        {f.path}
                      </code>
                      <Badge variant="outline" className="capitalize">
                        {f.status}
                      </Badge>
                      {f.decision && (
                        <Badge variant="secondary">{f.decision}</Badge>
                      )}
                    </div>
                    <details className="text-xs text-muted-foreground">
                      <summary className="w-fit cursor-pointer">
                        Evidence fingerprint
                      </summary>
                      <code className="mt-1 block break-all">{f.digest}</code>
                    </details>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || review.conflict}
                        onClick={() => void run("ignore", f.path)}
                      >
                        Ignore
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || review.conflict}
                        onClick={() => void run("intentional", f.path)}
                      >
                        Mark as intentional
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No supported repository evidence found.
              </p>
            )}
            {!review.exists && (
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">
                  Project brief{" "}
                  <span className="font-normal text-muted-foreground">
                    (optional)
                  </span>
                </legend>
                <FieldGroup className="grid gap-3 sm:grid-cols-2">
                  {[
                    "Objective",
                    "Language",
                    "Architecture",
                    "Database",
                    "Message broker",
                    "Testing",
                    "Deployment",
                    "Conventions",
                  ].map((label, i) => (
                    <Field key={label}>
                      <FieldLabel htmlFor={"builder-field-" + i}>
                        {label}
                      </FieldLabel>
                      <Input
                        id={"builder-field-" + i}
                        value={answers[label] ?? ""}
                        onChange={(e) =>
                          setAnswers({ ...answers, [label]: e.target.value })
                        }
                      />
                    </Field>
                  ))}
                </FieldGroup>
              </fieldset>
            )}
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t bg-muted/30 px-4 py-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              Close review
            </Button>
            <Button
              disabled={busy || review.conflict}
              onClick={() => void run("update")}
            >
              {busy && <Spinner data-icon="inline-start" />}
              Suggest Memory Bank update
            </Button>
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
