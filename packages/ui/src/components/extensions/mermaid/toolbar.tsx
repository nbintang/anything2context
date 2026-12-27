"use client";

import { Workflow } from "lucide-react";

import { useToolbar, useToolbarEditor } from "@/components/extensions/core/context";
import { extensionPresent } from "@/components/extensions/core/detection";
import { useEditable, useEditorState } from "@/components/extensions/core/editor-state";
import type { ToolbarComponentProps } from "@/components/extensions/core/types";
import { Button } from "@/components/extensions/ui/button";

export interface MermaidToolbarProps extends ToolbarComponentProps {
  label?: string;
}

export const MermaidToolbar = ({
  className,
  editor: editorProp,
  label: labelProp,
}: MermaidToolbarProps) => {
  const { labels } = useToolbar();
  const label = labelProp ?? labels.diagram;
  const editor = useToolbarEditor(editorProp);
  const editable = useEditable(editor);

  const unavailable =
    useEditorState(
      editor,
      (edit) =>
        edit.isDestroyed ||
        !extensionPresent(edit, "mermaid") ||
        !edit.can().setMermaid()
    ) ?? true;
  const disabled = unavailable || !editable;

  return (
    <Button
      className={className}
      size="icon-sm"
      disabled={disabled}
      tooltip={label}
      onClick={() => {
        if (editor && !editor.isDestroyed && !disabled) {
          editor.chain().focus().setMermaid().run();
        }
      }}
    >
      <Workflow />
    </Button>
  );
};
