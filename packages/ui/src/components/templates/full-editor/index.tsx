"use client";

import {
  Link,
  RichTextEditor,
  TwitterEmbed,
  YouTubeEmbed,
} from "@/components/editor";
import type { RichTextEditorVariant } from "@/components/editor";
import { Ai } from "@/components/extensions/ai";
import { AiMenu } from "@/components/extensions/ai/menu";
import type { AiTransport } from "@/components/extensions/ai/types";
import { Callout } from "@/components/extensions/callout";
import { CodeBlock } from "@/components/extensions/code-block";
import { Embed } from "@/components/extensions/embed";
import { Emoji } from "@/components/extensions/emoji";
import {
  ImagePlaceholder,
  ResizableImage,
} from "@/components/extensions/image-placeholder";
import { Markdown } from "@/components/extensions/markdown";
import { Mention } from "@/components/extensions/mention";
import type { MentionItem } from "@/components/extensions/mention";
import { Mermaid } from "@/components/extensions/mermaid";
import { PasteCleanup } from "@/components/extensions/paste-cleanup";
import { Table } from "@/components/extensions/table";
import { TableHoverOverlay } from "@/components/extensions/table/table-hover-overlay";
import { CharacterCount } from "@tiptap/extension-character-count";
import { Color } from "@tiptap/extension-color";
import { Highlight } from "@tiptap/extension-highlight";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { TextAlign } from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Underline } from "@tiptap/extension-underline";
import { useEditor } from "@tiptap/react";
import type {
  Content,
  Editor,
  EditorOptions,
  JSONContent,
} from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Suspense, useCallback, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { FullEditorToolbar } from "@/components/templates/full-editor/toolbar";

import "@/components/editor/style.css";
import "@/components/extensions/ai/style.css";
import "@/components/extensions/callout/style.css";
import "@/components/extensions/code-block/style.css";
import "@/components/extensions/image-placeholder/style.css";
import "@/components/extensions/mention/style.css";
import "@/components/extensions/table/style.css";
import "@/components/templates/full-editor/toolbar.css";

export interface FullEditorProps {
  aiTransport?: AiTransport;
  className?: string;
  content?: Content;
  contentType?: EditorOptions["contentType"];
  editorProps?: EditorOptions["editorProps"];
  footerContent?: ReactNode;
  markdownFilename?: string;
  onEnhanceSelection?: (text: string) => void;
  onChange?: (content: JSONContent, editor: Editor) => void;
  onReady?: (editor: Editor) => void;
  readOnly?: boolean;
  localDocument?: boolean;
  placeholder?: string;
  searchUsers?: (query: string) => MentionItem[] | Promise<MentionItem[]>;
  variant?: RichTextEditorVariant;
}

const FullEditorInner = ({
  aiTransport,
  className,
  content,
  contentType,
  editorProps = {},
  footerContent,
  onEnhanceSelection,
  markdownFilename = "document.md",
  onChange,
  onReady,
  readOnly = false,
  localDocument = false,
  placeholder = "Start typing...",
  searchUsers = () => [],
  variant = "default",
}: FullEditorProps) => {
  const markdownSource = contentType === "markdown";
  const transport = useRef(aiTransport);
  useLayoutEffect(() => {
    transport.current = aiTransport;
  }, [aiTransport]);
  const sendAi = useCallback<AiTransport>((request, options) => {
    if (!transport.current)
      throw new Error("AI is unavailable for this document.");
    return transport.current(request, options);
  }, []);
  const editor = useEditor({
    content,
    contentType,
    editorProps,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: false,
        underline: false,
      }),
      Link,
      Underline,
      Highlight.configure({ multicolor: !markdownSource }),
      ...(markdownSource
        ? [TaskList, TaskItem.configure({ nested: true })]
        : [
            TextStyle,
            Color.configure({ types: ["textStyle"] }),
            Subscript,
            Superscript,
            TwitterEmbed,
            YouTubeEmbed,
            TextAlign.configure({ types: ["heading", "paragraph"] }),
          ]),
      Placeholder.configure({ placeholder }),
      CharacterCount,
      CodeBlock,
      Callout,
      Embed,
      ...(!readOnly ? [Emoji] : []),
      ...(!readOnly && aiTransport
        ? [
            // The transport reads the latest draft only when an AI command runs.
            // oxlint-disable-next-line react/refs
            Ai.configure({
              contextLimit: 1000,
              transport: sendAi,
            }),
          ]
        : []),
      ...(localDocument ? [] : [Mermaid]),
      Table.configure({ resizable: true }),
      ...(localDocument ? [] : [ResizableImage, ImagePlaceholder]),
      Markdown.configure({ pasteMarkdown: true, markedOptions: { gfm: true } }),
      PasteCleanup,
      Mention.configure({
        debounce: 0,
        heading: "People",
        items: searchUsers,
      }),
    ],
    immediatelyRender: false,
    onCreate: ({ editor }) => onReady?.(editor),
    onUpdate: ({ editor: current, transaction }) => {
      // Keep the source intact when plugins normalize the document on mount or selection.
      if (markdownSource && (!current.isInitialized || !transaction.docChanged))
        return;
      onChange?.(current.getJSON(), current);
    },
    shouldRerenderOnTransaction: false,
  });

  return (
    <div className={cn("full-editor relative min-w-0", className)}>
      <RichTextEditor editor={editor} variant={variant} editable={!readOnly}>
        {!readOnly && editor && (
          <FullEditorToolbar
            editor={editor}
            markdownFilename={markdownFilename}
            markdownSource={markdownSource}
            localDocument={localDocument}
            onEnhanceSelection={onEnhanceSelection}
          />
        )}
        <RichTextEditor.Content className="px-2 [&_.ProseMirror]:min-h-[27rem]" />
        {!readOnly && (
          <RichTextEditor.Footer showWordCount>
            {footerContent}
          </RichTextEditor.Footer>
        )}
      </RichTextEditor>
      {!readOnly && <TableHoverOverlay editor={editor} />}
      {!readOnly && aiTransport && <AiMenu editor={editor} />}
    </div>
  );
};

// Tiptap's useEditor reads Math.random(), which Next.js `cacheComponents`
// rejects during prerender unless the component sits under a Suspense boundary.
export const FullEditor = (props: FullEditorProps) => (
  <Suspense fallback={null}>
    <FullEditorInner {...props} />
  </Suspense>
);
