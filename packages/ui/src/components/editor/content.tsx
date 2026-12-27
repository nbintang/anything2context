import { EditorContent } from "@tiptap/react";

import { useRichTextEditorContext } from "@/components/editor/core/context";
import type { RichTextEditorContentProps } from "@/components/editor/core/types";
import { cn } from "@/components/editor/ui/utils";

export const Content = ({
  children,
  className,
}: RichTextEditorContentProps) => {
  const { editor, preset, variant } = useRichTextEditorContext();

  return (
    <div className="relative">
      <EditorContent
        editor={editor}
        className={cn(
          "rte-content editorcn-content w-full",
          variant === "default" && "rounded-lg border border-(--rte-hairline) bg-[var(--card,var(--background))]",
          className
        )}
        data-preset={preset}
        spellCheck={false}
      />
      {children}
    </div>
  );
};
