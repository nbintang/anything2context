import { useState } from "react";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
    <section aria-label="Context Builder Wizard">
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => void run("review")}
      >
        Review repository evidence
      </Button>
      {review && (
        <>
          <h2>Memory Bank</h2>
          {!review.exists && (
            <FieldGroup>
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
          )}
          {review.conflict && (
            <p role="alert">
              Conflicting evidence block. Review the Markdown before updating.
            </p>
          )}
          {!review.findings.length && (
            <p>No supported repository evidence found.</p>
          )}
          {review.findings.map((f) => (
            <div key={f.path}>
              <code>{f.path}</code> · {f.status} {f.decision}{" "}
              <details>
                <summary>Evidence fingerprint</summary>
                <code>{f.digest}</code>
              </details>
              <Button
                variant="ghost"
                disabled={busy || review.conflict}
                onClick={() => void run("ignore", f.path)}
              >
                Ignore
              </Button>
              <Button
                variant="ghost"
                disabled={busy || review.conflict}
                onClick={() => void run("intentional", f.path)}
              >
                Mark as intentional
              </Button>
            </div>
          ))}
          <Button
            disabled={busy || review.conflict}
            onClick={() => void run("update")}
          >
            Suggest Memory Bank update
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
