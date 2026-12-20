"use client";

import { RichTextEditor } from "@/components/editor";
import { CalloutToolbar } from "@/components/extensions/callout/toolbar";
import { ImagePlaceholderToolbar } from "@/components/extensions/image-placeholder/toolbar";
import { MarkdownToolbar } from "@/components/extensions/markdown/toolbar";
import { MermaidToolbar } from "@/components/extensions/mermaid/toolbar";
import { TableToolbar } from "@/components/extensions/table/toolbar";
import type { Editor } from "@tiptap/react";
import { ListTodoIcon } from "lucide-react";

export const FullEditorToolbar = ({
  editor,
  markdownFilename,
  markdownSource,
  localDocument = false,
}: {
  editor: Editor | null;
  markdownFilename: string;
  markdownSource: boolean;
  localDocument?: boolean;
}) => (
  <RichTextEditor.Toolbar>
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.Bold />
      <RichTextEditor.Italic />
      <RichTextEditor.Underline />
      <RichTextEditor.Strikethrough />
      <RichTextEditor.Code />
      <RichTextEditor.ClearFormatting />
    </RichTextEditor.ControlsGroup>
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.H1 />
      <RichTextEditor.H2 />
      <RichTextEditor.H3 />
      <RichTextEditor.H4 />
      <RichTextEditor.H5 />
      <RichTextEditor.H6 />
    </RichTextEditor.ControlsGroup>
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.BulletList />
      <RichTextEditor.OrderedList />
      {markdownSource && (
        <RichTextEditor.Control
          aria-label="Task list"
          onClick={() => editor?.chain().focus().toggleTaskList().run()}
        >
          <ListTodoIcon className="rte-editor-icon" aria-hidden="true" />
        </RichTextEditor.Control>
      )}
      <RichTextEditor.Blockquote />
      <RichTextEditor.Hr />
    </RichTextEditor.ControlsGroup>
    {!markdownSource && (
      <RichTextEditor.ControlsGroup>
        <RichTextEditor.AlignLeft />
        <RichTextEditor.AlignCenter />
        <RichTextEditor.AlignRight />
        <RichTextEditor.AlignJustify />
      </RichTextEditor.ControlsGroup>
    )}
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.Link />
      <RichTextEditor.Unlink />
    </RichTextEditor.ControlsGroup>
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.Highlight />
      {!markdownSource && (
        <>
          <RichTextEditor.Subscript />
          <RichTextEditor.Superscript />
        </>
      )}
      <RichTextEditor.CodeBlock />
    </RichTextEditor.ControlsGroup>
    {!markdownSource && (
      <RichTextEditor.ControlsGroup>
        <RichTextEditor.YouTubeEmbed />
        <RichTextEditor.TwitterEmbed />
      </RichTextEditor.ControlsGroup>
    )}
    <RichTextEditor.ControlsGroup>
      <CalloutToolbar editor={editor} />
      {!localDocument && <ImagePlaceholderToolbar editor={editor} />}
      <TableToolbar editor={editor} />
      {!localDocument && <MermaidToolbar editor={editor} />}
      {!localDocument && (
        <MarkdownToolbar
          editor={editor}
          filename={markdownFilename}
          label={markdownSource ? "Impor atau ekspor Markdown" : undefined}
        />
      )}
    </RichTextEditor.ControlsGroup>
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.Undo />
      <RichTextEditor.Redo />
    </RichTextEditor.ControlsGroup>
  </RichTextEditor.Toolbar>
);
