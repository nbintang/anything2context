import type { Editor, Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { exitSuggestion } from "@tiptap/suggestion";
import { useEffect, useState } from "react";

const slashKey = new PluginKey("fullEditorInsert");

export function useSlashInsert(editor: Editor) {
  const [range, setRange] = useState<Range | null>(null);

  useEffect(() => {
    editor.registerPlugin(
      Suggestion({
        editor,
        char: "/",
        pluginKey: slashKey,
        allowedPrefixes: null,
        allow: ({ state, range }) => {
          const start = state.doc.resolve(range.from);
          const prefix = start.parent.textBetween(
            0,
            start.parentOffset,
            undefined,
            "\uFFFC",
          );
          return (
            !start.parent.type.spec.code &&
            !editor.isActive("link") &&
            !editor.isActive("code") &&
            (!prefix || /\s$/u.test(prefix))
          );
        },
        shouldShow: ({ query }) => query === "",
        render: () => ({
          onStart: ({ range }) => setRange(range),
          onUpdate: ({ range }) => setRange(range),
          onExit: () => setRange(null),
        }),
      }),
    );
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(slashKey);
    };
  }, [editor]);

  return {
    range,
    close: () => {
      if (range) exitSuggestion(editor.view, slashKey);
    },
    anchor: range
      ? {
          contextElement: editor.view.dom,
          getBoundingClientRect: () => {
            const { left, top, bottom } = editor.view.coordsAtPos(
              Math.min(range.to, editor.state.doc.content.size),
            );
            return new DOMRect(left, top, 0, bottom - top);
          },
        }
      : undefined,
  };
}
