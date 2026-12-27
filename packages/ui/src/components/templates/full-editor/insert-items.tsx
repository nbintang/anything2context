import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { CALLOUT_ICONS } from "@/components/extensions/callout/menu";
import {
  CALLOUT_VARIANTS,
  toCalloutVariant,
} from "@/components/extensions/callout/utils";
import { DEFAULT_EXTENSION_LABELS } from "@/components/extensions/core/labels";
import {
  COLUMN_ACTIONS,
  ROW_ACTIONS,
  TABLE_ACTIONS,
} from "@/components/extensions/table/actions";
import { useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import {
  CodeSquare,
  File,
  Image,
  MessageSquareWarning,
  Minus,
  Play,
  Quote,
  Smile,
  Sparkles,
  SquarePlay,
  Table2,
  Workflow,
} from "lucide-react";
import type { EditorCommand } from "@/components/templates/full-editor/toolbar-actions";
import { EditorMenu } from "@/components/templates/full-editor/toolbar-controls";

export type InsertDialogKind = "file" | "table" | "youtube" | "twitter";
export const tableSizeLimit = 10;

export function InsertItems({
  editor,
  markdownSource,
  localDocument,
  run,
  openDialog,
  openEmoji,
  hasAi,
}: {
  editor: Editor;
  markdownSource: boolean;
  localDocument: boolean;
  run: (command: EditorCommand) => void;
  openDialog: (kind: InsertDialogKind) => void;
  openEmoji: () => void;
  hasAi: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      table: editor.isActive("table"),
      header: editor.isActive("tableHeader"),
      quote: editor.isActive("blockquote"),
      codeBlock: editor.isActive("codeBlock"),
      callout: editor.isActive("callout")
        ? toCalloutVariant(editor.getAttributes("callout").variant)
        : null,
      canCallout: editor.can().setCallout(),
      tableActions: Object.fromEntries(
        Object.values(TABLE_ACTIONS).map((action) => [
          action.id,
          !action.command(editor.can().chain()).run(),
        ]),
      ),
    }),
  });

  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>Media</DropdownMenuLabel>
        <DropdownMenuItem
          onClick={() => run((chain) => chain.setEmbed("youtube"))}
        >
          <SquarePlay /> Embed
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openEmoji}>
          <Smile /> Emoji
        </DropdownMenuItem>
        {hasAi && (
          <DropdownMenuItem onClick={() => run((chain) => chain.aiOpen())}>
            <Sparkles /> Ask AI
          </DropdownMenuItem>
        )}
        {!localDocument && (
          <DropdownMenuItem
            onClick={() => run((chain) => chain.insertImagePlaceholder())}
          >
            <Image /> Image
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => openDialog("file")}>
          <File /> File
        </DropdownMenuItem>
        {!localDocument && (
          <DropdownMenuItem onClick={() => run((chain) => chain.setMermaid())}>
            <Workflow /> Diagram
          </DropdownMenuItem>
        )}
        {!markdownSource && (
          <>
            <DropdownMenuItem onClick={() => openDialog("youtube")}>
              <Play /> YouTube
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openDialog("twitter")}>
              <Quote /> X / Twitter
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>Blocks</DropdownMenuLabel>
        {state.table ? (
          <DropdownMenuSub closeParentOnEsc>
            <DropdownMenuSubTrigger>
              <Table2 /> Table
            </DropdownMenuSubTrigger>
            <EditorMenu side="right">
              {[
                ROW_ACTIONS.flat(),
                COLUMN_ACTIONS.flat(),
                ["mergeCells", "splitCell", "deleteTable"] as const,
              ].map((group, index) => (
                <DropdownMenuGroup key={group.join(",")}>
                  {index > 0 && <DropdownMenuSeparator />}
                  {index === 2 && (
                    <DropdownMenuCheckboxItem
                      checked={state.header}
                      onClick={() => run(TABLE_ACTIONS.headerRow.command)}
                    >
                      Header row
                    </DropdownMenuCheckboxItem>
                  )}
                  {group.map((id) => {
                    const {
                      icon: Icon,
                      label,
                      command,
                      danger,
                    } = TABLE_ACTIONS[id];
                    return (
                      <DropdownMenuItem
                        key={id}
                        disabled={state.tableActions[id]}
                        variant={danger ? "destructive" : "default"}
                        onClick={() => run(command)}
                      >
                        <Icon /> {DEFAULT_EXTENSION_LABELS[label]}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
              ))}
            </EditorMenu>
          </DropdownMenuSub>
        ) : (
          <DropdownMenuItem onClick={() => openDialog("table")}>
            <Table2 /> Table
          </DropdownMenuItem>
        )}
        <DropdownMenuSub closeParentOnEsc>
          <DropdownMenuSubTrigger
            disabled={!state.callout && !state.canCallout}
          >
            <MessageSquareWarning /> Callout
          </DropdownMenuSubTrigger>
          <EditorMenu side="right">
            {CALLOUT_VARIANTS.map((variant) => {
              const Icon = CALLOUT_ICONS[variant];
              return (
                <DropdownMenuCheckboxItem
                  key={variant}
                  checked={variant === state.callout}
                  onClick={() =>
                    run((chain) =>
                      state.callout
                        ? chain.updateCallout({ variant })
                        : chain.setCallout({ variant }),
                    )
                  }
                >
                  <Icon /> {variant[0]!.toUpperCase() + variant.slice(1)}
                </DropdownMenuCheckboxItem>
              );
            })}
            {state.callout && (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => run((chain) => chain.unsetCallout())}
              >
                Remove callout
              </DropdownMenuItem>
            )}
          </EditorMenu>
        </DropdownMenuSub>
        <DropdownMenuCheckboxItem
          checked={state.quote}
          onClick={() => run((chain) => chain.toggleBlockquote())}
        >
          <Quote /> Blockquote
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={state.codeBlock}
          onClick={() => run((chain) => chain.toggleCodeBlock())}
        >
          <CodeSquare /> Code block
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem
          onClick={() => run((chain) => chain.setHorizontalRule())}
        >
          <Minus /> Horizontal rule
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}
