"use client";

import { ImageIcon } from "lucide-react";

import { useToolbar, useToolbarEditor } from "@/components/extensions/core/context";
import { useEditorState } from "@/components/extensions/core/editor-state";
import type { ToolbarComponentProps } from "@/components/extensions/core/types";
import { Button } from "@/components/extensions/ui/button";

export const ImagePlaceholderToolbar = ({
  className,
  editor: editorProp,
}: ToolbarComponentProps) => {
  const { labels } = useToolbar();
  const editor = useToolbarEditor(editorProp);

  const disabled =
    useEditorState(
      editor,
      (edit) =>
        edit.isDestroyed ||
        !edit.extensionManager.extensions.some(
          (e) => e.name === "imagePlaceholder"
        )
    ) ?? true;

  return (
    <Button
      aria-label={labels.image}
      className={className}
      size="icon-sm"
      disabled={disabled}
      tooltip={labels.image}
      onClick={() => {
        if (editor && !editor.isDestroyed && !disabled) {
          editor.chain().focus().insertImagePlaceholder().run();
        }
      }}
    >
      <ImageIcon />
    </Button>
  );
};
