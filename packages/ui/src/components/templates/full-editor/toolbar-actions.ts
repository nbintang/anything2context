import type { ChainedCommands, Editor } from "@tiptap/core";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Eraser,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Redo2,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type EditorCommand = (chain: ChainedCommands) => ChainedCommands;

export interface ToolbarAction {
  label: string;
  icon: LucideIcon;
  command: EditorCommand;
  active?: (editor: Editor) => boolean;
  shortcut?: string;
  disabled?: (editor: Editor) => boolean;
}

const mark = (name: string) => (editor: Editor) => editor.isActive(name);
const alignment = (value: string) => (editor: Editor) =>
  editor.isActive({ textAlign: value });

export const undo: ToolbarAction = {
  label: "Undo",
  icon: Undo2,
  command: (c) => c.undo(),
  shortcut: "Mod+Z",
  disabled: (editor) => !editor.can().undo(),
};
export const redo: ToolbarAction = {
  label: "Redo",
  icon: Redo2,
  command: (c) => c.redo(),
  shortcut: "Mod+Shift+Z",
  disabled: (editor) => !editor.can().redo(),
};
export const bold: ToolbarAction = {
  label: "Bold",
  icon: Bold,
  command: (c) => c.toggleBold(),
  active: mark("bold"),
  shortcut: "Mod+B",
};
export const italic: ToolbarAction = {
  label: "Italic",
  icon: Italic,
  command: (c) => c.toggleItalic(),
  active: mark("italic"),
  shortcut: "Mod+I",
};
export const underline: ToolbarAction = {
  label: "Underline",
  icon: Underline,
  command: (c) => c.toggleUnderline(),
  active: mark("underline"),
  shortcut: "Mod+U",
};
export const strike: ToolbarAction = {
  label: "Strikethrough",
  icon: Strikethrough,
  command: (c) => c.toggleStrike(),
  active: mark("strike"),
  shortcut: "Mod+Shift+S",
};
export const highlight: ToolbarAction = {
  label: "Highlight",
  icon: Highlighter,
  command: (c) => c.toggleHighlight(),
  active: mark("highlight"),
  shortcut: "Mod+Shift+H",
};
export const bulletList: ToolbarAction = {
  label: "Bulleted list",
  icon: List,
  command: (c) => c.toggleBulletList(),
  active: mark("bulletList"),
  shortcut: "Mod+Shift+8",
};
export const orderedList: ToolbarAction = {
  label: "Numbered list",
  icon: ListOrdered,
  command: (c) => c.toggleOrderedList(),
  active: mark("orderedList"),
  shortcut: "Mod+Shift+7",
};
export const checklist: ToolbarAction = {
  label: "Checklist",
  icon: ListChecks,
  command: (c) => c.toggleTaskList(),
  active: mark("taskList"),
  shortcut: "Mod+Shift+9",
};

export const moreFormatting: ToolbarAction[] = [
  strike,
  {
    label: "Inline code",
    icon: Code,
    command: (c) => c.toggleCode(),
    active: mark("code"),
    shortcut: "Mod+E",
  },
  highlight,
  { label: "Clear formatting", icon: Eraser, command: (c) => c.unsetAllMarks() },
];

export const extraFormatting: ToolbarAction[] = [
  {
    label: "Align left",
    icon: AlignLeft,
    command: (c) => c.setTextAlign("left"),
    active: alignment("left"),
    shortcut: "Mod+Shift+L",
  },
  {
    label: "Align center",
    icon: AlignCenter,
    command: (c) => c.setTextAlign("center"),
    active: alignment("center"),
    shortcut: "Mod+Shift+E",
  },
  {
    label: "Align right",
    icon: AlignRight,
    command: (c) => c.setTextAlign("right"),
    active: alignment("right"),
    shortcut: "Mod+Shift+R",
  },
  {
    label: "Justify",
    icon: AlignJustify,
    command: (c) => c.setTextAlign("justify"),
    active: alignment("justify"),
    shortcut: "Mod+Shift+J",
  },
  {
    label: "Subscript",
    icon: Subscript,
    command: (c) => c.toggleSubscript(),
    active: mark("subscript"),
    shortcut: "Mod+,",
  },
  {
    label: "Superscript",
    icon: Superscript,
    command: (c) => c.toggleSuperscript(),
    active: mark("superscript"),
    shortcut: "Mod+.",
  },
];

export function shortcutLabel(label: string, shortcut?: string) {
  if (!shortcut) return label;
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  return `${label} (${shortcut.replace("Mod", modifier)})`;
}
