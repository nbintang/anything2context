import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { Braces, Eye, ListChecks, Save } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { api, type DraftContinuation, type DraftHandle } from "./workspace";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FullEditor } from "@/components/templates/full-editor";
import { ContextForm } from "./ContextForm";
import { contextRequest, type ContextSource } from "./context-api";

import { BuilderWizard } from "./BuilderWizard";
import { EnhanceDocument } from "./EnhanceDocument";

export function ContextEditor({
  path,
  onDirtyChange,
  projectId,
  draftHandle,
}: {
  path: string;
  onDirtyChange: (dirty: boolean) => void;
  projectId: string;
  draftHandle: Ref<DraftHandle>;
}) {
  const url = api("context", projectId, { path });
  const [source, setSource] = useState<ContextSource>();
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"visual" | "markdown" | "form">("visual");
  const [load, setLoad] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<{ start: number; end: number }>();
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<{
    diff: string;
    body: string;
    continuation?: DraftContinuation;
  }>();
  const dirty = source !== undefined && draft !== source.body;

  useEffect(() => {
    const controller = new AbortController();
    contextRequest<ContextSource>(url, { signal: controller.signal })
      .then((document) => {
        if (controller.signal.aborted) return;
        setSource(document);
        setDraft(document.body);
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [url, load]);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function reload() {
    setSource(undefined);
    setError("");
    setNotice("");
    setLoad((count) => count + 1);
  }

  async function submit(
    method: "POST" | "PUT",
    body: string,
    continuation?: DraftContinuation,
  ) {
    if (!source || busy) {
      continuation?.cancelled();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    const options = {
      method,
      headers: {
        "Content-Type": "application/json",
        "If-Match": source.revision,
      },
      body: JSON.stringify({ body }),
    };
    try {
      if (method === "POST") {
        const { diff } = await contextRequest<{ diff: string }>(url, options);
        setReview({ body, diff, continuation });
      } else {
        const { revision } = await contextRequest<{ revision: string }>(
          url,
          options,
        );
        setSource({ ...source, body, revision });
        setNotice("Tersimpan di disk.");
        toast.add({ title: "Document saved", type: "success" });
        continuation?.saved();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Permintaan gagal.");
      continuation?.cancelled();
    } finally {
      if (method === "PUT") setReview(undefined);
      setBusy(false);
    }
  }

  useImperativeHandle(draftHandle, () => ({
    review: (continuation) => {
      void submit("POST", draft, continuation);
    },
    discard: reload,
  }));

  return (
    <section className="min-w-0" aria-label="Editor konteks">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="min-w-0">
          <p className="mb-1 break-all font-mono text-xs text-muted-foreground">
            .contextant/{path}
          </p>
          <h1 className="break-all text-xl font-semibold tracking-tight">
            {path.split("/").at(-1)}
          </h1>
          {source?.metadata && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{source.metadata.scope}</Badge>
              <Badge variant="outline">{source.metadata.visibility}</Badge>
              <span className="text-xs text-muted-foreground">
                Updated {source.metadata.updated_at.slice(0, 10)}
              </span>
            </div>
          )}
        </div>
        {source && (
          <ButtonGroup aria-label="Aksi draf">
            {dirty && (
              <Button variant="outline" disabled={busy} onClick={reload}>
                Buang draf
              </Button>
            )}
            <Button
              disabled={!dirty || busy}
              onClick={() => void submit("POST", draft)}
            >
              <Save data-icon="inline-start" />
              Tinjau & simpan
            </Button>
          </ButtonGroup>
        )}
      </header>

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
          {!dirty && (
            <Button variant="outline" onClick={reload}>
              Muat ulang
            </Button>
          )}
        </Alert>
      )}
      {!source && !error && <p role="status">Memuat dokumen…</p>}
      {source && (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              aria-label="Mode editor"
              size="sm"
              spacing={0}
              variant="outline"
              value={[mode]}
              onValueChange={([next]) => {
                if (next === "visual" || next === "markdown" || next === "form")
                  setMode(next);
              }}
            >
              <ToggleGroupItem value="visual">
                <Eye data-icon="inline-start" /> Visual
              </ToggleGroupItem>
              <ToggleGroupItem value="markdown">
                <Braces data-icon="inline-start" /> Markdown
              </ToggleGroupItem>
              <ToggleGroupItem value="form">
                <ListChecks data-icon="inline-start" /> Form
              </ToggleGroupItem>
            </ToggleGroup>
            <p className="text-sm text-muted-foreground" role="status">
              {dirty ? "Draf belum disimpan" : notice}
            </p>
          </div>
          {mode === "form" ? (
            <ContextForm body={draft} onChange={setDraft} />
          ) : mode === "markdown" ? (
            <Field>
              <FieldLabel className="sr-only" htmlFor="markdown">
                Isi Markdown
              </FieldLabel>
              <Textarea
                onSelect={(event) => {
                  const { selectionStart: start, selectionEnd: end } =
                    event.currentTarget;
                  const offset = (index: number) => {
                    let raw = 0;
                    for (let i = 0; i < index; i++, raw++)
                      if (draft.startsWith("\r\n", raw)) raw++;
                    return raw;
                  };
                  setSelection(
                    end > start
                      ? { start: offset(start), end: offset(end) }
                      : undefined,
                  );
                }}
                id="markdown"
                className="min-h-[29rem] bg-card p-5 font-mono text-sm"
                spellCheck={false}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </Field>
          ) : (
            <FullEditor
              onEnhanceSelection={
                projectId && !dirty
                  ? (text) => {
                      const start = draft.indexOf(text);
                      setMode("markdown");
                      if (
                        !text ||
                        start < 0 ||
                        draft.indexOf(text, start + 1) !== -1
                      ) {
                        setSelection(undefined);
                        setNotice(
                          "Select the exact Markdown range to enhance.",
                        );
                        return;
                      }
                      setSelection({ start, end: start + text.length });
                      requestAnimationFrame(() => {
                        const input = document.getElementById("markdown");
                        if (input instanceof HTMLTextAreaElement) {
                          const index = (n: number) =>
                            draft.slice(0, n).replace(/\r\n?/g, "\n").length;
                          input.focus();
                          input.setSelectionRange(
                            index(start),
                            index(start + text.length),
                          );
                        }
                      });
                    }
                  : undefined
              }
              content={draft}
              contentType="markdown"
              editorProps={{
                attributes: {
                  "aria-label": "Editor visual",
                  "aria-multiline": "true",
                  role: "textbox",
                },
              }}
              markdownFilename={path.split("/").at(-1)}
              onChange={(_, editor) => setDraft(editor.getMarkdown())}
              placeholder="Tulis konteks proyek…"
              variant="subtle"
            />
          )}
        </>
      )}

      {projectId && source && !dirty && (
        <div
          role="group"
          aria-label="Document tools"
          className="mt-4 flex flex-wrap items-start gap-2 border-t pt-3"
        >
          <BuilderWizard
            key={"builder" + url + source.revision}
            url={api("builder", projectId, { path })}
            revision={source.revision}
            onDraft={(body) => {
              setDraft(body);
              setMode("markdown");
            }}
          />
          <EnhanceDocument
            key={url + source.revision}
            projectId={projectId}
            path={path}
            revision={source.revision}
            selection={mode === "markdown" ? selection : undefined}
            onSaved={reload}
          />
        </div>
      )}

      <AlertDialog
        open={review !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) {
            review?.continuation?.cancelled();
            setReview(undefined);
          }
        }}
      >
        <AlertDialogContent className="max-w-[calc(100%-2rem)] sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Tinjau perubahan</AlertDialogTitle>
            <AlertDialogDescription>
              Perubahan ini akan disimpan ke .contextant/{path}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <pre
            tabIndex={0}
            aria-label="Diff Markdown"
            className="max-h-[55vh] overflow-auto rounded-lg border bg-muted p-4 font-mono text-xs leading-relaxed"
          >
            {review?.diff}
          </pre>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || !review}
              onClick={() => {
                if (review) void submit("PUT", review.body, review.continuation);
              }}
            >
              {busy ? "Menyimpan…" : "Simpan ke disk"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
