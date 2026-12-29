import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FullEditor } from "@/components/templates/full-editor";

const leadingBlankLines = /^(?:[ \t]*\r?\n)+/;
const trailingNewlines = /(?:\r?\n)+$/;

function normalize(text: string) {
  return text
    .replace(leadingBlankLines, "")
    .replace(trailingNewlines, "")
    .replaceAll("\r\n", "\n");
}

export function VisualMarkdownEditor({
  body,
  prefix,
  label,
  filename,
  readOnly,
  onChange,
}: {
  body: string;
  prefix: string;
  label: string;
  filename?: string;
  readOnly: boolean;
  onChange: (source: string) => void;
}) {
  const [unsafe, setUnsafe] = useState(false);
  return (
    <>
      {unsafe && (
        <Alert>
          <AlertDescription>
            This Markdown cannot round-trip through the visual editor. Use
            Markdown to preserve its original syntax.
          </AlertDescription>
        </Alert>
      )}
      <FullEditor
        localDocument
        content={body}
        markdownFilename={filename}
        contentType="markdown"
        variant="subtle"
        readOnly={readOnly || unsafe}
        editorProps={{
          attributes: {
            "aria-label": label,
            role: "textbox",
            "aria-multiline": "true",
            "aria-readonly": String(readOnly || unsafe),
          },
        }}
        onReady={(editor) => {
          if (normalize(editor.getMarkdown()) !== normalize(body)) {
            setUnsafe(true);
            editor.setEditable(false, false);
          }
        }}
        onChange={(_, editor) => {
          if (readOnly || unsafe || !editor.isEditable) return;
          const leading = leadingBlankLines.exec(body)?.[0] ?? "";
          const trailing =
            trailingNewlines.exec(body.slice(leading.length))?.[0] ?? "";
          const text = editor.getMarkdown().replace(trailingNewlines, "");
          const content =
            prefix.endsWith("\r\n") || body.includes("\r\n")
              ? text.replace(/\r?\n/g, "\r\n")
              : text;
          onChange(prefix + leading + content + trailing);
        }}
      />
    </>
  );
}
