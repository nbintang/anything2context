import { getMarkRange } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { extractTweetId } from "@/components/editor/controls/twitter-control";
import { getYouTubeId } from "@/components/editor/controls/youtube-control";
import type { InsertDialogKind } from "@/components/templates/full-editor/insert-items";
import { tableSizeLimit } from "@/components/templates/full-editor/insert-items";
import type { EditorCommand } from "@/components/templates/full-editor/toolbar-actions";

import { runEditorCommand } from "@/components/templates/full-editor/editor-command";
import type { EditorTarget } from "@/components/templates/full-editor/editor-command";

type DialogKind = InsertDialogKind | "link";

const titles: Record<DialogKind, string> = {
  file: "Insert file",
  table: "Insert table",
  link: "Link",
  youtube: "Insert YouTube video",
  twitter: "Insert X post",
};

function relativeFile(path: string) {
  const normalized = path.replaceAll("\\", "/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    normalized.includes(":") ||
    /[\p{Cc}]/u.test(normalized) ||
    /\/(?:\.{1,2})?$/.test(normalized) ||
    normalized === "." ||
    normalized === ".."
  )
    return null;
  const href = normalized
    .split("/")
    .map((part) =>
      encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"),
    )
    .join("/");
  return { href, label: normalized.split("/").at(-1)! };
}

function TableSize({
  insert,
}: {
  insert: (rows: number, cols: number) => void;
}) {
  const [rows, setRows] = useState("1");
  const [cols, setCols] = useState("1");
  const [extent, setExtent] = useState(6);
  const pointer = useRef<number | null>(null);
  const sizeAt = (event: PointerEvent<HTMLDivElement>) => {
    const cell = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-table-size]");
    if (!cell || !event.currentTarget.contains(cell)) return;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    setRows(String(row));
    setCols(String(col));
    setExtent((size) =>
      Math.min(tableSizeLimit, Math.max(size, row + 1, col + 1)),
    );
    return { row, col };
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        insert(Number(rows), Number(cols));
      }}
    >
      <div
        className="grid w-fit max-w-full touch-none gap-1"
        style={{ gridTemplateColumns: `repeat(${extent}, minmax(0, 1fr))` }}
        aria-hidden="true"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || !sizeAt(event)) return;
          event.preventDefault();
          pointer.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (
            pointer.current === event.pointerId ||
            (pointer.current === null && event.pointerType === "mouse")
          ) {
            sizeAt(event);
          }
        }}
        onPointerCancel={() => {
          pointer.current = null;
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return;
          pointer.current = null;
          const size = sizeAt(event);
          if (size) insert(size.row, size.col);
        }}
      >
        {Array.from({ length: extent * extent }, (_, index) => {
          const row = Math.floor(index / extent) + 1;
          const col = (index % extent) + 1;
          return (
            <span
              key={`${row}-${col}`}
              data-table-size=""
              data-row={row}
              data-col={col}
              data-selected={
                (row <= Number(rows) && col <= Number(cols)) || undefined
              }
              className="size-5 cursor-pointer rounded-sm border border-border data-[selected]:border-primary data-[selected]:bg-primary"
            />
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label>
          Rows
          <Input
            type="number"
            required
            min={1}
            max={tableSizeLimit}
            value={rows}
            onChange={(event) => setRows(event.target.value)}
          />
        </label>
        <label>
          Columns
          <Input
            type="number"
            required
            min={1}
            max={tableSizeLimit}
            value={cols}
            onChange={(event) => setCols(event.target.value)}
          />
        </label>
      </div>
      <Button type="submit">Insert</Button>
    </form>
  );
}

export function EditorDialog({
  editor,
  kind,
  target,
  close,
}: {
  editor: Editor;
  kind: DialogKind;
  target: EditorTarget;
  close: () => void;
}) {
  const current = useRef(target);
  const [value, setValue] = useState(() =>
    kind === "link" ? String(editor.getAttributes("link").href ?? "") : "",
  );
  const [error, setError] = useState("");
  const applied = useRef(false);

  useEffect(() => {
    const mapTarget = ({ transaction }: { transaction: Transaction }) => {
      const { selection, slash } = current.current;
      current.current = {
        selection: selection.map(transaction.mapping),
        slash: slash && {
          from: transaction.mapping.map(slash.from, 1),
          to: transaction.mapping.map(slash.to, -1),
        },
      };
    };
    editor.on("transaction", mapTarget);
    return () => {
      editor.off("transaction", mapTarget);
    };
  }, [editor]);

  const submit = (command: EditorCommand) => {
    if (runEditorCommand(editor, command, current.current)) {
      applied.current = true;
      close();
    } else {
      setError("This action is unavailable at the current cursor position.");
    }
  };

  const submitValue = () => {
    const input = value.trim();
    if (kind === "file") {
      const file = relativeFile(input);
      if (!file) {
        setError("Enter a relative path such as ../attachments/guide.pdf.");
        return;
      }
      const replaceSelection =
        current.current.selection.resolve(editor.state.doc).empty ||
        current.current.slash;
      submit((chain) =>
        replaceSelection
          ? chain.insertContent({
              type: "text",
              text: file.label,
              marks: [{ type: "link", attrs: { href: file.href } }],
            })
          : chain.setLink({ href: file.href }),
      );
    } else if (kind === "youtube") {
      const id = getYouTubeId(input);
      if (!id) {
        setError("Enter a valid YouTube video URL or ID.");
        return;
      }
      submit((chain) => chain.setYouTubeEmbed(id));
    } else if (kind === "twitter") {
      const id = extractTweetId(input);
      if (!id) {
        setError("Enter a valid X post URL or ID.");
        return;
      }
      submit((chain) => chain.setTwitterEmbed(id));
    } else if (kind === "link") {
      const selection = current.current.selection.resolve(editor.state.doc);
      const link = editor.schema.marks.link;
      if (!input) {
        submit((chain) => chain.extendMarkRange("link").unsetLink());
      } else if (
        selection.empty &&
        link &&
        !getMarkRange(selection.$from, link)
      ) {
        if (!editor.can().setLink({ href: input })) {
          setError("Enter a valid link URL.");
          return;
        }
        submit((chain) =>
          chain.insertContent({
            type: "text",
            text: input,
            marks: [{ type: "link", attrs: { href: input } }],
          }),
        );
      } else {
        submit((chain) =>
          chain.extendMarkRange("link").setLink({ href: input }),
        );
      }
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="full-editor-dialog"
        showCloseButton={false}
        finalFocus={() => (applied.current ? false : editor.view.dom)}
      >
        <DialogTitle>{titles[kind]}</DialogTitle>
        {kind === "table" ? (
          <TableSize
            insert={(rows, cols) =>
              submit((chain) =>
                chain.insertTable({ rows, cols, withHeaderRow: true }),
              )
            }
          />
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              submitValue();
            }}
          >
            {kind === "file" && (
              <DialogDescription>
                Enter a path relative to the folder containing this document.
              </DialogDescription>
            )}
            <Input
              aria-label={
                kind === "file" ? "File path" : "URL or ID"
              }
              aria-invalid={Boolean(error)}
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setError("");
              }}
              placeholder={
                kind === "file" ? "../attachments/guide.pdf" : undefined
              }
              required={kind !== "link"}
            />
            <Button type="submit">
              {kind === "link" ? "Save link" : "Insert"}
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
      </DialogContent>
    </Dialog>
  );
}
