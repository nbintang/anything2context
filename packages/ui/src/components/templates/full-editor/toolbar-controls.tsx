import {
  HIGHLIGHT_COLORS,
  readRecentColors,
  rememberColor,
  TEXT_COLORS,
} from "@/components/editor/bubble-menu/palette";
import {
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/editor/primitives/tooltip";
import type { ComponentProps } from "react";
import { useState } from "react";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { runEditorCommand } from "@/components/templates/full-editor/editor-command";
import type { ToolbarAction } from "@/components/templates/full-editor/toolbar-actions";
import { shortcutLabel } from "@/components/templates/full-editor/toolbar-actions";

export function EditorMenu(props: ComponentProps<typeof DropdownMenuContent>) {
  return <DropdownMenuContent {...props} className="full-editor-menu" />;
}

export function ToolbarButton({
  label,
  shortcut,
  active,
  children,
  ...props
}: ComponentProps<"button"> & {
  label: string;
  shortcut?: string;
  active?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {shortcutLabel(label, shortcut ?? "Enter / Space")}
      </TooltipContent>
    </Tooltip>
  );
}

export function ActionButton({
  action,
  editor,
}: {
  action: ToolbarAction;
  editor: Editor;
}) {
  const { active, disabled } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      active: action.active?.(editor),
      disabled: action.disabled?.(editor),
    }),
  });
  return (
    <ToolbarButton
      label={action.label}
      shortcut={action.shortcut}
      active={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => runEditorCommand(editor, action.command)}
    >
      <action.icon aria-hidden="true" />
    </ToolbarButton>
  );
}

export function ActionItem({
  action,
  editor,
}: {
  action: ToolbarAction;
  editor: Editor;
}) {
  const { active, disabled } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      active: action.active?.(editor),
      disabled: action.disabled?.(editor),
    }),
  });
  const content = (
    <>
      <action.icon aria-hidden="true" />{" "}
      {shortcutLabel(action.label, action.shortcut)}
    </>
  );
  const onClick = () => runEditorCommand(editor, action.command);
  return active === undefined ? (
    <DropdownMenuItem disabled={disabled} onClick={onClick}>
      {content}
    </DropdownMenuItem>
  ) : (
    <DropdownMenuCheckboxItem
      checked={active}
      disabled={disabled}
      onClick={onClick}
    >
      {content}
    </DropdownMenuCheckboxItem>
  );
}

export function ColorItems({
  editor,
  type,
}: {
  editor: Editor;
  type: "text" | "highlight";
}) {
  const mark = type === "text" ? "textStyle" : "highlight";
  const colors = type === "text" ? TEXT_COLORS : HIGHLIGHT_COLORS;
  const active = useEditorState({
    editor,
    selector: ({ editor }) => editor.getAttributes(mark).color,
  });
  const [recent, setRecent] = useState(readRecentColors);
  const renderColor = ({ color, label }: { color: string; label: string }) => (
    <DropdownMenuCheckboxItem
      key={color}
      checked={active === color}
      onClick={() => {
        const applied = runEditorCommand(editor, (chain) =>
          type === "text"
            ? active === color
              ? chain.unsetColor()
              : chain.setColor(color)
            : active === color
              ? chain.unsetHighlight()
              : chain.setHighlight({ color }),
        );
        if (applied)
          setRecent(rememberColor(readRecentColors(), { type, color, label }));
      }}
    >
      <span
        aria-hidden="true"
        className="size-3.5 rounded-full border border-border"
        style={{ backgroundColor: color }}
      />
      {label}
    </DropdownMenuCheckboxItem>
  );
  const recentColors = recent.filter((item) => item.type === type);
  return (
    <>
      {recentColors.length > 0 && (
        <DropdownMenuGroup>
          <DropdownMenuLabel>Recently used</DropdownMenuLabel>
          {recentColors.map(renderColor)}
          <DropdownMenuSeparator />
        </DropdownMenuGroup>
      )}
      {colors.map(renderColor)}
    </>
  );
}
