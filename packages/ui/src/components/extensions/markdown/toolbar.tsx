"use client";

import type { Editor } from "@tiptap/core";
import { Copy, FileDown, FileText, FileUp } from "lucide-react";
import { useState } from "react";

import {
  copyMarkdown,
  downloadMarkdown,
  importMarkdownFile,
} from "@/components/extensions/markdown";
import { useToolbar, useToolbarEditor } from "@/components/extensions/core/context";
import { useEditorState } from "@/components/extensions/core/editor-state";
import type { ToolbarComponentProps } from "@/components/extensions/core/types";
import { Button } from "@/components/extensions/ui/button";
import { DropdownMenuItem } from "@/components/extensions/ui/dropdown-item";
import { Popover } from "@/components/extensions/ui/popover";
import { PopoverContent } from "@/components/extensions/ui/popover-content";

export interface MarkdownToolbarProps extends ToolbarComponentProps {
  filename?: string;
  label?: string;
}

export const MarkdownToolbar = ({
  className,
  editor: editorProp,
  filename,
  label,
}: MarkdownToolbarProps) => {
  const { labels } = useToolbar();
  const editor = useToolbarEditor(editorProp);
  const [open, setOpen] = useState(false);

  const disabled =
    useEditorState(editor, (edit) => edit.isDestroyed || !edit.markdown) ??
    true;

  const run = (action: (target: Editor) => unknown) => {
    setOpen(false);
    if (editor && !disabled) {
      action(editor);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="start"
      sideOffset={6}
      trigger={
        <Button
          aria-label={label ?? labels.markdown}
          className={className}
          size="icon-sm"
          disabled={disabled}
          tooltip={label ?? labels.markdown}
        >
          <FileText />
        </Button>
      }
    >
      <PopoverContent role="menu" style={{ minWidth: "11rem", padding: 4 }}>
        <DropdownMenuItem onClick={() => run(importMarkdownFile)}>
          <FileUp />
          {labels.importMarkdown}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => run((target) => downloadMarkdown(target, filename))}
        >
          <FileDown />
          {labels.exportMarkdown}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run(copyMarkdown)}>
          <Copy />
          {labels.copyMarkdown}
        </DropdownMenuItem>
      </PopoverContent>
    </Popover>
  );
};
