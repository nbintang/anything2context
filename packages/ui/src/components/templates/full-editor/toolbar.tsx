import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  copyMarkdown,
  downloadMarkdown,
  importMarkdownFile,
} from "@/components/extensions/markdown";
import { AiBubbleButton } from "@/components/extensions/ai/menu";
import { openEmojiPicker } from "@/components/extensions/emoji";
import { extensionPresent } from "@/components/extensions/core/detection";
import { isTextSelection } from "@tiptap/core";
import type { Range } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { ChevronDown, Link2, MoreHorizontal, Plus, Unlink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EditorDialog } from "@/components/templates/full-editor/editor-dialog";
import { getTarget, runEditorCommand } from "@/components/templates/full-editor/editor-command";
import { InsertItems } from "@/components/templates/full-editor/insert-items";
import type { InsertDialogKind } from "@/components/templates/full-editor/insert-items";
import { useSlashInsert } from "@/components/templates/full-editor/slash-insert";
import {
  bold,
  bulletList,
  checklist,
  extraFormatting,
  highlight,
  italic,
  moreFormatting,
  orderedList,
  redo,
  strike,
  underline,
  undo,
} from "@/components/templates/full-editor/toolbar-actions";
import {
  ActionButton,
  ActionItem,
  ColorItems,
  EditorMenu,
  ToolbarButton,
} from "@/components/templates/full-editor/toolbar-controls";
import { moveToolbarFocus, useToolbarLayout } from "@/components/templates/full-editor/toolbar-layout";

const headings = [1, 2, 3, 4, 5, 6] as const;
const bubbleKey = "fullEditorSelection";

export function FullEditorToolbar({
  editor,
  markdownFilename,
  markdownSource,
  localDocument,
  onEnhanceSelection,
}: {
  editor: Editor;
  markdownFilename: string;
  markdownSource: boolean;
  localDocument: boolean;
  onEnhanceSelection?: (text: string) => void;
}) {
  const { slot, toolbar, width, dock } = useToolbarLayout(editor);
  const bubble = useRef<HTMLDivElement>(null);
  const slashMenu = useRef<HTMLDivElement>(null);
  const dismissed = useRef("");
  const slash = useSlashInsert(editor);
  const [insertOpen, setInsertOpen] = useState(false);
  const [dialog, setDialog] = useState<{
    kind: InsertDialogKind | "link";
    target: ReturnType<typeof getTarget>;
  } | null>(null);
  const { heading, link, unlink } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading:
        headings.find((level) => editor.isActive("heading", { level })) ?? 0,
      link: editor.isActive("link"),
      unlink: editor.state.selection.empty && editor.isActive("link"),
    }),
  });
  const openLink = useCallback(
    () => setDialog({ kind: "link", target: getTarget(editor, null) }),
    [editor],
  );

  const hideBubble = useCallback(() => {
    const { from, to } = editor.state.selection;
    dismissed.current = `${from}:${to}`;
    editor.commands.setMeta(bubbleKey, "hide");
  }, [editor]);
  const showBubble = useCallback(
    ({ state }: { state: Editor["state"] }) => {
      const { selection } = state;
      const key = `${selection.from}:${selection.to}`;
      if (key !== dismissed.current) dismissed.current = "";
      return (
        !dismissed.current &&
        editor.isEditable &&
        !editor.isActive("codeBlock") &&
        !selection.empty &&
        isTextSelection(selection)
      );
    },
    [editor],
  );

  useEffect(() => {
    const keydown = (event: globalThis.KeyboardEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const inEditor = editor.view.dom.contains(target);
      const inBubble = bubble.current?.contains(target);
      if (
        inEditor &&
        slashMenu.current?.hasAttribute("data-open") &&
        (event.key === "ArrowDown" || event.key === "ArrowUp")
      ) {
        const items = slashMenu.current.querySelectorAll<HTMLElement>(
          '[role^="menuitem"]:not([aria-disabled="true"])',
        );
        const item =
          event.key === "ArrowDown" ? items[0] : items[items.length - 1];
        if (item) {
          event.preventDefault();
          event.stopPropagation();
          item.focus({ preventScroll: true });
        }
      }
      if (event.altKey && event.key === "F10" && (inEditor || inBubble)) {
        event.preventDefault();
        const container =
          !inBubble && bubble.current?.isConnected
            ? bubble.current
            : toolbar.current;
        container
          ?.querySelector<HTMLButtonElement>("button:not(:disabled)")
          ?.focus();
      }
      if (
        event.key === "Escape" &&
        (inBubble || (inEditor && bubble.current?.isConnected))
      ) {
        event.preventDefault();
        event.stopPropagation();
        hideBubble();
        editor.commands.focus();
      }
    };
    const pointer = (event: globalThis.PointerEvent) => {
      if (
        bubble.current?.isConnected &&
        event.target instanceof Element &&
        !bubble.current.contains(event.target) &&
        !event.target.closest(".full-editor-menu")
      ) {
        hideBubble();
      }
    };
    const editLink = () => {
      if (editor.view.dom.contains(document.activeElement)) openLink();
    };
    window.addEventListener("edit-link", editLink);
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("pointerdown", pointer);
    return () => {
      window.removeEventListener("edit-link", editLink);
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("pointerdown", pointer);
    };
  }, [editor, hideBubble, openLink, toolbar]);

  const lists = markdownSource
    ? [bulletList, orderedList, checklist]
    : [bulletList, orderedList];
  const formatting = [bold, italic, underline];
  // Mirrors the fixed button widths, horizontal padding and group dividers in toolbar.css.
  const menuWidths = 106 + 44 + 72 + 8 + 2 * 9;
  const groups = {
    history: [undo, redo],
    format: [...formatting],
    lists: [...lists],
    link: true,
    unlink,
  };
  const requiredWidth = () =>
    menuWidths +
    44 *
      (groups.history.length +
        groups.format.length +
        groups.lists.length +
        Number(groups.link) +
        Number(groups.unlink)) +
    9 * (Number(groups.history.length > 0) + Number(groups.lists.length > 0));
  while (requiredWidth() > width && groups.lists.length) groups.lists.pop();
  if (requiredWidth() > width) groups.unlink = false;
  if (requiredWidth() > width) groups.link = false;
  while (requiredWidth() > width && groups.format.length) groups.format.pop();
  while (requiredWidth() > width && groups.history.length) groups.history.pop();

  const overflow = [
    ...[undo, redo].slice(groups.history.length),
    ...formatting.slice(groups.format.length),
    ...lists.slice(groups.lists.length),
  ];
  const removeLink = () =>
    runEditorCommand(editor, (chain) =>
      chain.extendMarkRange("link").unsetLink(),
    );
  const openInsertDialog = (kind: InsertDialogKind, range: Range | null) =>
    setDialog({ kind, target: getTarget(editor, range) });
  const hasAi = extensionPresent(editor, "ai");
  const insertItems = (range: Range | null) => (
    <InsertItems
      editor={editor}
      markdownSource={markdownSource}
      localDocument={localDocument}
      run={(command) =>
        runEditorCommand(editor, command, getTarget(editor, range))
      }
      openDialog={(kind) => openInsertDialog(kind, range)}
      openEmoji={() => {
        if (
          runEditorCommand(editor, (chain) => chain, getTarget(editor, range))
        ) {
          requestAnimationFrame(() => {
            if (!editor.isDestroyed && editor.isEditable)
              openEmojiPicker(editor);
          });
        }
      }}
      hasAi={hasAi}
    />
  );

  return (
    <>
      <div className="full-editor-toolbar-slot" ref={slot}>
        <div
          role="toolbar"
          aria-label="Editor toolbar"
          aria-orientation="horizontal"
          ref={toolbar}
          className="full-editor-toolbar"
          data-docked={dock || undefined}
          onKeyDown={moveToolbarFocus}
        >
          {groups.history.length > 0 && (
            <div className="full-editor-group">
              {groups.history.map((action) => (
                <ActionButton
                  key={action.label}
                  action={action}
                  editor={editor}
                />
              ))}
            </div>
          )}
          <div className="full-editor-group">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                className="full-editor-style"
                aria-label={
                  heading
                    ? `Text style, Heading ${heading}`
                    : "Text style, Plain text"
                }
              >
                {heading ? `Heading ${heading}` : "Plain text"}{" "}
                <ChevronDown aria-hidden="true" />
              </DropdownMenuTrigger>
              <EditorMenu aria-label="Text style">
                <DropdownMenuRadioGroup value={String(heading)}>
                  <DropdownMenuRadioItem
                    value="0"
                    onClick={() =>
                      runEditorCommand(editor, (chain) => chain.setParagraph())
                    }
                  >
                    Plain text
                  </DropdownMenuRadioItem>
                  {headings.map((level) => (
                    <DropdownMenuRadioItem
                      key={level}
                      value={String(level)}
                      onClick={() =>
                        runEditorCommand(editor, (chain) =>
                          chain.setHeading({ level }),
                        )
                      }
                    >
                      Heading {level}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </EditorMenu>
            </DropdownMenu>
          </div>
          <div className="full-editor-group">
            {groups.format.map((action) => (
              <ActionButton
                key={action.label}
                action={action}
                editor={editor}
              />
            ))}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                render={
                  <ToolbarButton label="More formatting">
                    <MoreHorizontal aria-hidden="true" />
                  </ToolbarButton>
                }
              />
              <EditorMenu aria-label="More formatting">
                {moreFormatting.map((action) => (
                  <ActionItem
                    key={action.label}
                    action={action}
                    editor={editor}
                  />
                ))}
                {!markdownSource && (
                  <>
                    <DropdownMenuSeparator />
                    {extraFormatting.map((action) => (
                      <ActionItem
                        key={action.label}
                        action={action}
                        editor={editor}
                      />
                    ))}
                    <DropdownMenuSub closeParentOnEsc>
                      <DropdownMenuSubTrigger>
                        Text color
                      </DropdownMenuSubTrigger>
                      <EditorMenu side="right">
                        <ColorItems editor={editor} type="text" />
                      </EditorMenu>
                    </DropdownMenuSub>
                  </>
                )}
                {!localDocument && (
                  <DropdownMenuSub closeParentOnEsc>
                    <DropdownMenuSubTrigger>
                      Import or export Markdown
                    </DropdownMenuSubTrigger>
                    <EditorMenu side="right">
                      <DropdownMenuItem
                        onClick={() => importMarkdownFile(editor)}
                      >
                        Import Markdown
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          downloadMarkdown(editor, markdownFilename)
                        }
                      >
                        Download Markdown
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void copyMarkdown(editor)}
                      >
                        Copy Markdown
                      </DropdownMenuItem>
                    </EditorMenu>
                  </DropdownMenuSub>
                )}
                {(overflow.length > 0 ||
                  !groups.link ||
                  (unlink && !groups.unlink)) && (
                  <DropdownMenuGroup className="full-editor-overflow">
                    <DropdownMenuLabel>Toolbar actions</DropdownMenuLabel>
                    {overflow.map((action) => (
                      <ActionItem
                        key={action.label}
                        action={action}
                        editor={editor}
                      />
                    ))}
                    {!groups.link && (
                      <DropdownMenuCheckboxItem
                        checked={link}
                        onClick={openLink}
                      >
                        Link
                      </DropdownMenuCheckboxItem>
                    )}
                    {unlink && !groups.unlink && (
                      <DropdownMenuItem onClick={removeLink}>
                        Remove link
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                )}
              </EditorMenu>
            </DropdownMenu>
          </div>
          {groups.lists.length > 0 && (
            <div className="full-editor-group">
              {groups.lists.map((action) => (
                <ActionButton
                  key={action.label}
                  action={action}
                  editor={editor}
                />
              ))}
            </div>
          )}
          <div className="full-editor-group">
            {groups.link && (
              <ToolbarButton
                label="Link"
                shortcut="Mod+K"
                active={link}
                onClick={openLink}
              >
                <Link2 aria-hidden="true" />
              </ToolbarButton>
            )}
            {groups.unlink && (
              <ToolbarButton
                label="Remove link"
                onMouseDown={(event) => event.preventDefault()}
                onClick={removeLink}
              >
                <Unlink aria-hidden="true" />
              </ToolbarButton>
            )}
            <DropdownMenu
              modal={false}
              open={insertOpen}
              onOpenChange={setInsertOpen}
            >
              <DropdownMenuTrigger className="full-editor-insert">
                <Plus aria-hidden="true" /> Insert
              </DropdownMenuTrigger>
              <EditorMenu aria-label="Insert">{insertItems(null)}</EditorMenu>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <DropdownMenu
        modal={false}
        open={Boolean(slash.range)}
        onOpenChangeComplete={(open) => {
          if (
            open &&
            editor.view.dom.contains(document.activeElement) &&
            !window.matchMedia("(pointer: coarse)").matches
          ) {
            slashMenu.current?.focus({ preventScroll: true });
          }
        }}
        onOpenChange={(open, details) => {
          if (!open) {
            slash.close();
            if (details.reason === "escape-key") editor.commands.focus();
          }
        }}
      >
        <EditorMenu
          ref={slashMenu}
          anchor={slash.anchor}
          aria-label="Insert"
          finalFocus={false}
        >
          {slash.range && insertItems(slash.range)}
        </EditorMenu>
      </DropdownMenu>
      <BubbleMenu
        editor={editor}
        pluginKey={bubbleKey}
        shouldShow={showBubble}
        options={{
          offset: 8,
          placement: "top",
          flip: true,
          shift: true,
          scrollTarget:
            editor.view.dom.closest<HTMLElement>(
              '[data-slot="workspace-content"]',
            ) ?? window,
        }}
        className="z-30"
      >
        <div
          className="full-editor-bubble"
          ref={bubble}
          role="toolbar"
          aria-label="Selection formatting"
          onKeyDown={moveToolbarFocus}
        >
          {[bold, italic, strike, highlight].map((action) => (
            <ActionButton key={action.label} action={action} editor={editor} />
          ))}
          <ToolbarButton
            label="Link"
            shortcut="Mod+K"
            active={link}
            onClick={openLink}
          >
            <Link2 aria-hidden="true" />
          </ToolbarButton>
          {!markdownSource && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger
                render={
                  <ToolbarButton label="Highlight color">
                    <ChevronDown aria-hidden="true" />
                  </ToolbarButton>
                }
              />
              <EditorMenu aria-label="Highlight color">
                <ColorItems editor={editor} type="highlight" />
              </EditorMenu>
            </DropdownMenu>
          )}
          {hasAi && <AiBubbleButton editor={editor} />}
          {onEnhanceSelection && (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const { from, to } = editor.state.selection;
                onEnhanceSelection(
                  editor.state.doc.textBetween(from, to, "\n"),
                );
              }}
            >
              Enhance selection
            </button>
          )}
        </div>
      </BubbleMenu>
      {dialog && (
        <EditorDialog
          editor={editor}
          {...dialog}
          close={() => setDialog(null)}
        />
      )}
    </>
  );
}
