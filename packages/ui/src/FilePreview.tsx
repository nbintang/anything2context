import {
  createElement,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Download, WrapText } from "lucide-react";
import type { FilePreviewData } from "@anything2context/core/file-preview";
import { splitSkillMarkdown } from "@anything2context/core/skills";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FullEditor } from "@/components/templates/full-editor";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { downloadResource } from "@/resource-download";
import { previewFileIcon } from "@/file-preview-icon";

function fileActionUrl(
  url: string,
  mode: "image" | "download",
  revision?: string,
) {
  const parameters = new URLSearchParams({ mode });
  if (revision) parameters.set("revision", revision);
  return url + (url.includes("?") ? "&" : "?") + parameters;
}

const metadataMessage = {
  binary: "Inline preview is unavailable for this file type.",
  encoding:
    "This file has an unsupported text encoding or contains binary data.",
  oversized: "This file exceeds the 1 MiB inline preview limit.",
  restricted: "Access to this package file is restricted.",
};

const maxHighlightedBytes = 256 * 1024;
const maxNumberedLines = 5000;

function SourceViewer({
  data,
  wrap,
}: {
  data: FilePreviewData;
  wrap: boolean;
}) {
  const content = data.preview.kind === "text" ? data.preview.content : "";
  const numbered =
    content.split("\n", maxNumberedLines + 1).length <= maxNumberedLines;
  const language =
    numbered && data.file.size <= maxHighlightedBytes
      ? data.file.language
      : null;
  const lines = useHighlightedCode(content, language);
  return (
    <CodeBlockContent
      lineNumbers={numbered}
      wrap={wrap}
      className="max-h-[60dvh]"
      aria-label={`${data.file.relativePath} contents`}
    >
      {lines
        ? lines.map((line, index) => (
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))
        : content}
    </CodeBlockContent>
  );
}

function ImageViewer({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <Alert variant="destructive" className="m-3 w-auto">
      <AlertDescription>
        Could not load this image. Refresh the file and try again.
      </AlertDescription>
    </Alert>
  ) : (
    <div className="flex min-h-24 items-center justify-center px-3 py-4">
      <img
        src={url}
        alt={name}
        className="max-h-[55dvh] max-w-full object-contain"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

const viewers = {
  text: ({ data, raw, wrap }: ViewerProps) => {
    if (data.preview.kind !== "text") return null;
    if (!data.preview.content)
      return <p className="p-3 text-muted-foreground">This file is empty.</p>;
    if (data.file.category === "markdown" && !raw) {
      const content =
        data.file.relativePath === "SKILL.md"
          ? splitSkillMarkdown(data.preview.content).body
          : data.preview.content;
      return (
        <div className="max-h-[60dvh] overflow-auto">
          <FullEditor
            key={data.file.revision}
            readOnly
            localDocument
            allowEmbeds={false}
            variant="subtle"
            contentType="markdown"
            content={content}
          />
        </div>
      );
    }
    return <SourceViewer data={data} wrap={wrap} />;
  },
  image: ({ data, url }: ViewerProps) => (
    <ImageViewer
      key={data.file.revision}
      url={fileActionUrl(url, "image", data.file.revision)}
      name={data.file.name}
    />
  ),
  metadata: ({ data }: ViewerProps) =>
    data.preview.kind === "metadata" && (
      <p className="p-3 text-muted-foreground">
        {metadataMessage[data.preview.reason]}
      </p>
    ),
};

interface ViewerProps {
  data: FilePreviewData;
  url: string;
  raw: boolean;
  wrap: boolean;
}

function PreviewAction({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function FilePreview({
  data,
  url,
  loading,
  error,
  retry,
  extra,
}: {
  data?: FilePreviewData;
  url: string;
  loading?: boolean;
  error?: string;
  retry?: () => void;
  extra?: ReactNode;
}) {
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            Retry Preview
          </Button>
        )}
      </Alert>
    );
  if (loading)
    return (
      <Skeleton
        className="h-32 w-full"
        role="status"
        aria-label="Loading file preview"
      />
    );
  if (!data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        File unavailable.
      </p>
    );
  return <LoadedPreview key={url} data={data} url={url} extra={extra} />;
}

function LoadedPreview({
  data,
  url,
  extra,
}: {
  data: FilePreviewData;
  url: string;
  extra?: ReactNode;
}) {
  const { file, preview } = data;
  const [wrap, setWrap] = useState(false);
  const [raw, setRaw] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const markdown = preview.kind === "text" && file.category === "markdown";
  const Viewer = viewers[preview.kind];
  const size =
    file.size < 1024
      ? `${file.size} B`
      : `${(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KiB`;
  async function download() {
    setDownloading(true);
    setError("");
    try {
      await downloadResource(
        fileActionUrl(url, "download", file.revision),
        {},
        file.name,
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setDownloading(false);
    }
  }
  return (
    <CodeBlock size="sm" className="bg-card">
      <CodeBlockHeader>
        <CodeBlockTitle title={file.relativePath}>
          {createElement(previewFileIcon(file.relativePath, file.category), {
            "aria-hidden": true,
          })}
          {file.relativePath}
        </CodeBlockTitle>
        <CodeBlockActions>
          {markdown && (
            <Button size="xs" variant="ghost" onClick={() => setRaw(!raw)}>
              {raw ? "Render Markdown" : "Show Raw Markdown"}
            </Button>
          )}
          {preview.kind === "text" && (!markdown || raw) && (
            <PreviewAction label="Wrap lines">
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Wrap lines"
                aria-pressed={wrap}
                onClick={() => setWrap(!wrap)}
              >
                <WrapText />
              </Button>
            </PreviewAction>
          )}
          {preview.kind === "text" && (
            <PreviewAction label="Copy original text">
              <CodeBlockCopyButton value={preview.content} />
            </PreviewAction>
          )}
          {file.downloadable && (
            <PreviewAction label="Download original file">
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Download original file"
                disabled={downloading}
                onClick={() => void download()}
              >
                <Download />
              </Button>
            </PreviewAction>
          )}
          {extra}
        </CodeBlockActions>
      </CodeBlockHeader>
      {error && (
        <Alert variant="destructive" className="m-3 w-auto">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Viewer data={data} url={url} raw={raw} wrap={wrap} />
      <CodeBlockFooter className="flex-wrap justify-between pt-2">
        <span>{file.label}</span>
        <span>
          {[
            file.encoding,
            size,
            file.modified && preview.kind === "metadata"
              ? new Date(file.modified).toLocaleString()
              : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </CodeBlockFooter>
    </CodeBlock>
  );
}
