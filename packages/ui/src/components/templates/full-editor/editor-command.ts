import type { Editor, Range } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { SelectionBookmark } from "@tiptap/pm/state";
import type { EditorCommand } from "@/components/templates/full-editor/toolbar-actions";

export interface EditorTarget {
  selection: SelectionBookmark;
  slash: Range | null;
}

export function getTarget(editor: Editor, slash: Range | null): EditorTarget {
  return { selection: editor.state.selection.getBookmark(), slash };
}

export function runEditorCommand(
  editor: Editor,
  command: EditorCommand,
  target?: EditorTarget,
) {
  if (editor.isDestroyed || !editor.isEditable) return false;
  if (!target) return command(editor.chain().focus()).run();
  const { slash, selection } = target;
  if (
    slash &&
    (slash.to <= slash.from ||
      editor.state.doc.textBetween(slash.from, slash.to) !== "/")
  )
    return false;

  let applied = false;
  // A failed insertion must leave both the selection and the slash intact.
  const transaction = editor.captureTransaction(() => {
    const chain = editor.chain().command(({ tr }) => {
      tr.setSelection(selection.resolve(tr.doc));
      if (slash) tr.delete(slash.from, slash.to);
      return true;
    });
    applied = command(chain).run();
  });
  if (applied && transaction) {
    editor.view.dispatch(slash ? closeHistory(transaction) : transaction);
    editor.commands.focus();
  }
  return applied;
}
