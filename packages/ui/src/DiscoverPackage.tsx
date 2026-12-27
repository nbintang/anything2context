import { useState } from "react";
import type { RegistrySearchRow } from "@anything2context/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SkillFiles } from "@/SkillEditor";
import { managedApi, useResource } from "@/workspace";

export function DiscoverPackage({
  entry,
  catalogVersion,
  close,
  review,
  view,
}: {
  entry: RegistrySearchRow;
  catalogVersion?: string;
  close: () => void;
  review: () => void;
  view: (name: string) => void;
}) {
  const [file, setFile] = useState("SKILL.md");
  const [loadFiles, setLoadFiles] = useState(false);
  const [retry, setRetry] = useState(0);
  const { source } = entry;
  const preview = useResource<{
    files: string[];
    directories: string[];
    text?: string;
    bytes?: number;
  }>(
    loadFiles
      ? managedApi("/discover/package", {
          id: entry.id,
          commit: source.commit,
          file,
        })
      : undefined,
    retry,
  );
  const data = preview.data;
  const packageLink =
    source.repositoryUrl +
    "/tree/" +
    source.commit +
    (source.packagePath
      ? "/" + source.packagePath.split("/").map(encodeURIComponent).join("/")
      : "");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{entry.displayName ?? entry.name}</DialogTitle>
          <DialogDescription>
            {source.repository} · {entry.relationship}
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="overview">
          <TabsList aria-label="Registry package details">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="files">Files</TabsTrigger>
            <TabsTrigger value="source">Source</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="flex flex-col gap-3 pt-3">
            <p className="break-words">{entry.description}</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="outline">{entry.category}</Badge>
              {entry.tags.map((tag) => (
                <Badge key={tag} variant="secondary">
                  {tag}
                </Badge>
              ))}
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
              <dt>Package license</dt>
              <dd>{entry.packageLicense ?? "Unknown"}</dd>
              <dt>Repository license</dt>
              <dd>{entry.repositoryLicense ?? "Unknown"}</dd>
              <dt>Files</dt>
              <dd>
                {entry.fileCount} · {entry.packageBytes.toLocaleString()} bytes
              </dd>
              <dt>Indexed</dt>
              <dd>{new Date(entry.indexedAt).toLocaleString()}</dd>
              <dt>Security review</dt>
              <dd>Unreviewed</dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              Check the upstream terms before using or redistributing the
              package.
            </p>
          </TabsContent>
          <TabsContent value="files" className="flex flex-col gap-3 pt-3">
            {!loadFiles ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-muted-foreground">
                  Preview requires access to the indexed GitHub revision.
                </p>
                <Button variant="outline" onClick={() => setLoadFiles(true)}>
                  Load Package Files
                </Button>
              </div>
            ) : preview.error ? (
              <>
                <Alert variant="destructive">
                  <AlertDescription>{preview.error}</AlertDescription>
                </Alert>
                <Button
                  variant="outline"
                  className="self-start"
                  onClick={() => setRetry(retry + 1)}
                >
                  Retry Preview
                </Button>
              </>
            ) : data ? (
              <>
                <div className="grid min-w-0 gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
                  <div className="max-h-72 overflow-auto">
                    <SkillFiles
                      files={data.files}
                      directories={data.directories}
                      current={file}
                      open={setFile}
                    />
                  </div>
                  <pre
                    className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md border p-3 text-xs"
                    aria-label={file + " contents"}
                  >
                    {data.text ??
                      (data.bytes === undefined
                        ? "File unavailable."
                        : "Text preview unavailable · " +
                          data.bytes.toLocaleString() +
                          " bytes")}
                  </pre>
                </div>
              </>
            ) : (
              <p role="status" className="flex items-center gap-2">
                <Spinner /> Loading package files…
              </p>
            )}
          </TabsContent>
          <TabsContent value="source" className="flex flex-col gap-3 pt-3">
            <div className="flex flex-wrap gap-3">
              <a
                href={source.repositoryUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Source repository
              </a>
              <a
                href={packageLink}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Package at indexed revision
              </a>
            </div>
            {source.archived && (
              <Badge variant="outline" className="self-start">
                Archived repository
              </Badge>
            )}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
              <dt>Catalog ID</dt>
              <dd className="break-all font-mono">{entry.id}</dd>
              <dt>Package path</dt>
              <dd className="break-all font-mono">
                {source.packagePath || "."}
              </dd>
              <dt>Manifest</dt>
              <dd className="break-all font-mono">{source.manifestPath}</dd>
              <dt>Commit</dt>
              <dd className="break-all font-mono">{source.commit}</dd>
              <dt>Manifest SHA-256</dt>
              <dd className="break-all font-mono">{entry.manifestDigest}</dd>
              {catalogVersion && (
                <>
                  <dt>Catalog version</dt>
                  <dd className="break-all font-mono">{catalogVersion}</dd>
                </>
              )}
              <dt>SKILL.md license</dt>
              <dd>{entry.packageLicense ?? "Unknown"}</dd>
              <dt>GitHub repository license</dt>
              <dd>{entry.repositoryLicense ?? "Unknown"}</dd>
            </dl>
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Close
          </Button>
          {entry.managedName && (
            <Button
              variant="outline"
              onClick={() => {
                close();
                view(entry.managedName!);
              }}
            >
              View in My Skills
            </Button>
          )}
          {entry.relationship !== "Imported" &&
            entry.relationship !== "Already available" && (
              <Button onClick={review}>Review Import</Button>
            )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
