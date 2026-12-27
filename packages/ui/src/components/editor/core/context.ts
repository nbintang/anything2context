import type { Editor } from "@tiptap/react";
import { createContext, useContext } from "react";

import type { RichTextEditorIcons } from "@/components/editor/icons/icon-types";
import type { TooltipHandle } from "@/components/editor/primitives/tooltip";
import type { RichTextEditorLabels } from "@/components/editor/core/labels";
import type { RichTextEditorPreset, RichTextEditorVariant } from "@/components/editor/core/types";

interface RichTextEditorContextValue {
  editor: Editor | null;
  labels: RichTextEditorLabels;
  icons: RichTextEditorIcons;
  variant: RichTextEditorVariant;
  preset: RichTextEditorPreset;
  editable: boolean;
  tooltip: TooltipHandle;
}

export const RichTextEditorContext =
  createContext<RichTextEditorContextValue | null>(null);

export const useRichTextEditorContext = (): RichTextEditorContextValue => {
  const context = useContext(RichTextEditorContext);
  if (!context) {
    throw new Error(
      "useRichTextEditorContext must be used within RichTextEditor"
    );
  }
  return context;
};
