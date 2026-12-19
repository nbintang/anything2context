import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { contextRequest } from "./context-api";
import { renderDiff } from "@contextant/core/diff";

export function Management({
  project,
  disabled,
  onDirtyChange,
}: {
  project: string;
  disabled: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const query = new URLSearchParams(project ? { project } : {});
  const [settings, setSettings] = useState<{
    source: string;
    before: string;
  }>();
  const [reviewSettings, setReviewSettings] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [preview, setPreview] = useState<{
    token: string;
    changes: { path: string; diff: string }[];
  }>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    onDirtyChange(settings?.source !== settings?.before);
    return () => onDirtyChange(false);
  }, [settings, onDirtyChange]);
  async function act(action: () => Promise<void>) {
    try {
      setNotice("");
      await action();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    }
  }
  return (
    <section className="my-4 space-y-3" aria-label="Pengaturan dan ekspor">
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() =>
          act(async () => {
            const data = await contextRequest<{ source: string }>(
              `/api/settings?${query}`,
            );
            setSettings({ source: data.source, before: data.source });
            setReviewSettings(false);
          })
        }
      >
        Edit konfigurasi
      </Button>
      {settings && (
        <div>
          <p>
            Atur targets, inherit_global, settings, serta skills
            enabled/version. Metadata schema_version wajib dipertahankan.
          </p>
          <Textarea
            aria-label="Konfigurasi YAML"
            value={settings.source}
            onChange={(event) => {
              setSettings({ ...settings, source: event.target.value });
              setReviewSettings(false);
            }}
          />
          {reviewSettings && (
            <pre aria-label="Tinjauan konfigurasi">
              {renderDiff(settings.before, settings.source)}
            </pre>
          )}
          <Button
            disabled={disabled}
            onClick={() =>
              act(async () => {
                if (!reviewSettings) {
                  setReviewSettings(true);
                  return;
                }
                await contextRequest(`/api/settings?${query}`, {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(settings),
                });
                setSettings(undefined);
                setReviewSettings(false);
                setNotice("Konfigurasi tersimpan.");
              })
            }
          >
            {reviewSettings ? "Konfirmasi konfigurasi" : "Tinjau konfigurasi"}
          </Button>
          <Button variant="outline" onClick={() => setSettings(undefined)}>
            Batal
          </Button>
        </div>
      )}
      {project && (
        <div>
          <label>
            <input
              type="checkbox"
              checked={includePrivate}
              onChange={(event) => {
                setIncludePrivate(event.target.checked);
                setPreview(undefined);
              }}
            />{" "}
            Sertakan konteks privat dalam file proyek
          </label>
          <Button
            disabled={disabled}
            onClick={() =>
              act(async () => {
                query.set("includePrivate", String(includePrivate));
                setPreview(
                  await contextRequest(`/api/export?${query}`, {
                    method: "POST",
                  }),
                );
              })
            }
          >
            Tinjau ekspor
          </Button>
          {preview && (
            <div>
              {preview.changes.map((change) => (
                <pre
                  className="max-h-80 overflow-auto whitespace-pre-wrap text-xs"
                  key={change.path}
                >
                  {change.path}
                  {"\n"}
                  {change.diff}
                </pre>
              ))}
              <Button
                disabled={disabled}
                onClick={() =>
                  act(async () => {
                    await contextRequest(`/api/export?${query}`, {
                      method: "PUT",
                      headers: { "If-Match": preview.token },
                    });
                    setPreview(undefined);
                    setNotice("Ekspor tersimpan.");
                  })
                }
              >
                Konfirmasi ekspor
              </Button>
              <Button variant="outline" onClick={() => setPreview(undefined)}>
                Batal
              </Button>
            </div>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
