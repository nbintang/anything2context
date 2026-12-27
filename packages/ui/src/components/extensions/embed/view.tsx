"use client";

import type { ReactNodeViewProps } from "@tiptap/react";
import { NodeViewWrapper } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AudioLines,
  Copy,
  Image as ImageIcon,
  Link,
  Maximize2,
  MoreHorizontal,
  Play,
  Trash2,
  Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";

import { useToolbar } from "../core/context";
import { useEditable } from "../core/editor-state";
import type { ExtensionLabelKey } from "../core/labels";
import { Button } from "../ui/button";
import { DropdownMenuContent } from "../ui/dropdown-content";
import { DropdownMenuItem } from "../ui/dropdown-item";
import { DropdownMenu } from "../ui/dropdown-menu";
import { DropdownMenuSeparator } from "../ui/dropdown-separator";
import { Input } from "../ui/input";
import { Popover } from "../ui/popover";
import { PopoverContent } from "../ui/popover-content";
import { Separator } from "../ui/separator";
import { cn } from "../ui/utils";
import type { EmbedAlign, EmbedAttributes, EmbedKind } from "./types";
import { detectEmbedKind, getYouTubeId, parseEmbedUrl } from "./utils";

interface KindConfig {
  Icon: LucideIcon;
  label: ExtensionLabelKey;
  placeholder: ExtensionLabelKey;
}

const KINDS: Record<EmbedKind, KindConfig> = {
  audio: {
    Icon: AudioLines,
    label: "embedAudio",
    placeholder: "embedAudioPlaceholder",
  },
  image: { Icon: ImageIcon, label: "image", placeholder: "imagePlaceholder" },
  video: {
    Icon: Video,
    label: "embedVideo",
    placeholder: "embedVideoPlaceholder",
  },
  youtube: {
    Icon: Play,
    label: "embedYouTube",
    placeholder: "embedYouTubePlaceholder",
  },
};

const KIND_ORDER = Object.keys(KINDS) as EmbedKind[];

const ALIGNS: {
  align: EmbedAlign;
  Icon: LucideIcon;
  label: ExtensionLabelKey;
}[] = [
  { Icon: AlignLeft, align: "left", label: "alignLeft" },
  { Icon: AlignCenter, align: "center", label: "alignCenter" },
  { Icon: AlignRight, align: "right", label: "alignRight" },
];

const MIN_WIDTH: Record<EmbedKind, number> = {
  audio: 240,
  image: 120,
  video: 200,
  youtube: 200,
};

interface EmbedFormProps {
  initialKind: EmbedKind;
  initialUrl?: string;
  onKindChange?: (kind: EmbedKind) => void;
  onSubmit: (uri: string, kind: EmbedKind) => void;
}

const EmbedForm = ({
  initialKind,
  initialUrl = "",
  onKindChange,
  onSubmit,
}: EmbedFormProps) => {
  const { labels } = useToolbar();
  const [kind, setKind] = useState(initialKind);
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const uri = parseEmbedUrl(url);
    if (!uri) {
      setError(labels.invalidEmbedUrl);
      return;
    }
    const resolved = detectEmbedKind(uri) ?? kind;
    if (resolved === "youtube" && !getYouTubeId(uri)) {
      setError(labels.invalidYouTubeUrl);
      return;
    }
    onSubmit(uri, resolved);
  };

  return (
    <form className="ext-embed-form grid gap-2.5" onSubmit={handleSubmit}>
      <div className="ext-embed-kinds grid grid-cols-4 h-9 gap-0.5 rounded-lg bg-muted p-0.5 dark:bg-background">
        {KIND_ORDER.map((value) => {
          const { Icon, label } = KINDS[value];
          return (
            <Button
              active={value === kind}
              className="ext-embed-kind min-w-0 h-8 gap-1.5 rounded-md border border-transparent px-1.5 text-[0.8125rem] font-medium text-muted-foreground [transition:color_150ms_ease-out,background-color_150ms_ease-out] hover:bg-transparent hover:text-foreground active:scale-100 data-[state=on]:border-border/60 data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-[0_1px_2px_rgb(0_0_0/0.06)] dark:data-[state=on]:bg-accent dark:data-[state=on]:shadow-none [&>svg]:size-3.5"
              key={value}
              onClick={() => {
                setKind(value);
                onKindChange?.(value);
                setError(null);
              }}
            >
              <Icon />
              {labels[label]}
            </Button>
          );
        })}
      </div>
      <Input
        aria-label="Media URL"
        aria-invalid={error ? true : undefined}
        autoFocus
        className="ext-embed-input rounded-lg border-border/60 text-[0.875rem]"
        onChange={(event) => {
          setUrl(event.target.value);
          setError(null);
        }}
        placeholder={labels.embedUrlPlaceholder}
        type="url"
        value={url}
      />
      {error ? (
        <p className="ext-embed-error m-0 text-[0.75rem] text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        className="ext-embed-submit h-8 w-full rounded-lg border-transparent bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary)_85%,black)] hover:text-primary-foreground"
        type="submit"
      >
        {labels.embed}
      </Button>
      <p className="ext-embed-hint m-0 text-center text-[0.75rem] text-muted-foreground">
        {labels.embedHint}
      </p>
    </form>
  );
};

interface EmbedMediaProps {
  interactive: boolean;
  kind: EmbedKind;
  uri: string;
}

const EmbedMedia = ({ interactive, kind, uri }: EmbedMediaProps) => {
  const [loaded, setLoaded] = useState(false);
  const { Icon, label } = KINDS[kind];
  const { labels } = useToolbar();
  const videoId = kind === "youtube" ? getYouTubeId(uri) : null;
  const host = videoId ? "YouTube" : new URL(uri).hostname;
  if (!loaded) {
    return (
      <Button
        className="h-auto w-full whitespace-normal p-3"
        onClick={() => setLoaded(true)}
      >
        <Icon data-icon="inline-start" />
        Load {labels[label]} from {host}
      </Button>
    );
  }
  const media = cn(
    "ext-embed-media block w-full",
    !interactive && "pointer-events-none",
  );
  return videoId ? (
    <iframe
      allow="encrypted-media; picture-in-picture"
      allowFullScreen
      className={cn(media, "aspect-video border-0")}
      referrerPolicy="origin"
      src={`https://www.youtube-nocookie.com/embed/${videoId}`}
      title="YouTube video"
    />
  ) : (
    <iframe
      className={cn(
        media,
        "border-0",
        kind === "audio" ? "h-16" : "aspect-video",
      )}
      sandbox=""
      src={`/api/media-preview?${new URLSearchParams({ kind, url: uri })}`}
      title={labels[label]}
    />
  );
};

const useAnchorRect = (
  ref: React.RefObject<HTMLElement | null>,
  active: boolean,
) => {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) {
      setRect(null);
      return;
    }
    const update = () => setRect(el.getBoundingClientRect());
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [active, ref]);

  return rect;
};

const resolveKind = (value: unknown): EmbedKind =>
  typeof value === "string" && Object.hasOwn(KINDS, value)
    ? (value as EmbedKind)
    : "youtube";

const dataAttributes = (attrs: EmbedAttributes, kind: EmbedKind) => ({
  "data-align": attrs.align,
  "data-node": kind,
  "data-type": "embed",
  "data-uri": attrs.uri ?? undefined,
});

const EmbedPlaceholder = ({
  node,
  selected,
  updateAttributes,
}: ReactNodeViewProps) => {
  const { labels } = useToolbar();
  const attrs = node.attrs as EmbedAttributes;
  const kind = resolveKind(attrs.node);
  const [formOpen, setFormOpen] = useState(false);
  const { Icon, placeholder } = KINDS[kind];

  return (
    <NodeViewWrapper
      className="ext-embed-placeholder my-2 w-full select-none"
      {...dataAttributes(attrs, kind)}
    >
      <Popover
        align="start"
        onOpenChange={setFormOpen}
        open={formOpen}
        trigger={
          <button
            aria-label={labels[placeholder]}
            className={cn(
              "ext-embed-trigger block w-full rounded-[14px] border border-border/60 bg-muted/50 p-[3px] [transition:background-color_150ms_ease-out,box-shadow_150ms_ease-out] hover:bg-muted focus-visible:shadow-[0_0_0_2px_var(--ring)] dark:bg-white/[0.04] cursor-pointer text-left focus-visible:outline-none",
              selected &&
                "ext-embed-trigger--selected [&>.ext-embed-trigger-panel]:ring-2 [&>.ext-embed-trigger-panel]:ring-primary/80",
            )}
            type="button"
          >
            <span className="ext-embed-trigger-panel flex gap-3 rounded-[10px] border border-border/60 bg-card p-3 shadow-xs dark:bg-background/60 dark:shadow-none items-center">
              <span className="ext-embed-tile grid shrink-0 size-10 rounded-[10px] border-2 border-background bg-muted text-muted-foreground shadow-[0_1px_3px_rgb(0_0_0/0.14)] [&>svg]:size-[18px] place-items-center">
                <Icon />
              </span>
              <span className="ext-embed-trigger-text grid min-w-0 gap-0.5">
                <span className="ext-embed-trigger-title truncate text-[0.875rem] font-medium text-foreground">
                  {labels[placeholder]}
                </span>
                <span className="ext-embed-trigger-description text-[0.75rem] text-muted-foreground">
                  {labels.embedPlaceholderHint}
                </span>
              </span>
            </span>
          </button>
        }
      >
        <PopoverContent className="ext-embed-popover w-md max-w-[min(calc(100vw-2rem),28rem)] rounded-xl p-3 ring-0 border border-border/60">
          <EmbedForm
            initialKind={kind}
            onKindChange={(next) => updateAttributes({ node: next })}
            onSubmit={(uri, next) => {
              setFormOpen(false);
              updateAttributes({ node: next, uri });
            }}
          />
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  );
};

type EmbedViewProps = ReactNodeViewProps & { editable: boolean; uri: string };

const EmbedBlock = ({
  deleteNode,
  editable,
  editor,
  getPos,
  node,
  selected,
  updateAttributes,
  uri,
}: EmbedViewProps) => {
  const { labels } = useToolbar();
  const attrs = node.attrs as EmbedAttributes;
  const kind = resolveKind(attrs.node);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    side: number;
    startWidth: number;
    startX: number;
  } | null>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const showActions =
    editable && selected && Boolean(attrs.uri) && dragWidth === null;
  const anchor = useAnchorRect(wrapperRef, showActions);

  const submit = (uri: string, next: EmbedKind) => {
    setFormOpen(false);
    updateAttributes({ node: next, uri });
  };

  const duplicate = () => {
    const pos = getPos();
    if (typeof pos !== "number") {
      return;
    }
    setMoreOpen(false);
    editor
      .chain()
      .focus()
      .insertContentAt(pos + node.nodeSize, node.toJSON())
      .run();
  };

  const startResize =
    (side: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
      const el = wrapperRef.current;
      if (!el) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        side: attrs.align === "center" ? side * 2 : side,
        startWidth: el.offsetWidth,
        startX: event.clientX,
      };
      setDragWidth(el.offsetWidth);
    };

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const parent = wrapperRef.current?.parentElement;
    if (!drag || !parent) {
      return;
    }
    const next = drag.startWidth + (event.clientX - drag.startX) * drag.side;
    setDragWidth(Math.min(Math.max(next, MIN_WIDTH[kind]), parent.clientWidth));
  };

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const parent = wrapperRef.current?.parentElement;
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (dragRef.current && dragWidth !== null && parent) {
      updateAttributes({
        width: dragWidth >= parent.clientWidth ? "100%" : Math.round(dragWidth),
      });
    }
    dragRef.current = null;
    setDragWidth(null);
  };

  const width = dragWidth ?? attrs.width;

  return (
    <>
      <NodeViewWrapper
        className={cn(
          "ext-embed group/embed relative max-w-full my-4 select-none",
          attrs.align === "left" && "mr-auto",
          attrs.align === "right" && "ml-auto",
          attrs.align === "center" && "mx-auto",
        )}
        ref={wrapperRef}
        style={{ width: typeof width === "number" ? `${width}px` : width }}
        {...dataAttributes(attrs, kind)}
      >
        <div
          className={cn(
            "ext-embed-frame rounded-[14px] border border-border/60 bg-muted/50 p-[3px] dark:bg-white/[0.04]",
            editable &&
              selected &&
              "ext-embed-frame--selected [&>.ext-embed-panel]:ring-2 [&>.ext-embed-panel]:ring-primary/80",
          )}
        >
          <div className="ext-embed-panel overflow-hidden rounded-[10px] border border-border/60 bg-card shadow-xs [transition:box-shadow_150ms_ease-out] dark:bg-background/60 dark:shadow-none">
            <EmbedMedia
              key={`${kind}:${uri}`}
              interactive={!editable || (selected && dragWidth === null)}
              kind={kind}
              uri={uri}
            />
          </div>
        </div>
        {editable
          ? [-1, 1].map((side) => (
              <div
                aria-hidden
                className={cn(
                  "ext-embed-resize absolute inset-y-0 z-10 flex w-4 cursor-col-resize touch-none items-center",
                  side < 0 ? "left-0 justify-start" : "right-0 justify-end",
                  dragWidth !== null && "ext-embed-resize--active",
                )}
                key={side}
                onPointerCancel={endResize}
                onPointerDown={startResize(side)}
                onPointerMove={moveResize}
                onPointerUp={endResize}
              >
                <div
                  className={cn(
                    "ext-embed-resize-bar h-12 max-h-[60%] w-1 rounded-full bg-foreground/30 opacity-0 [transition:opacity_150ms_ease-out] group-hover/embed:opacity-100",
                    (selected || dragWidth !== null) &&
                      "ext-embed-resize-bar--visible opacity-100",
                  )}
                />
              </div>
            ))
          : null}
      </NodeViewWrapper>

      {showActions && anchor
        ? createPortal(
            <div
              className="ext-embed-actions fixed z-60 flex gap-1 rounded-xl border border-border/60 bg-popover p-1 text-popover-foreground shadow-[0_8px_30px_-12px_rgb(0_0_0/0.15)] items-center"
              style={{
                right: window.innerWidth - anchor.right,
                top: anchor.bottom + 8,
              }}
            >
              {ALIGNS.map(({ Icon, align, label }) => (
                <Button
                  active={attrs.align === align}
                  key={align}
                  onClick={() => updateAttributes({ align })}
                  size="icon-sm"
                  tooltip={labels[label]}
                >
                  <Icon />
                </Button>
              ))}
              <Separator orientation="vertical" />
              <Popover
                align="end"
                onOpenChange={setFormOpen}
                open={formOpen}
                trigger={
                  <Button size="icon-sm" tooltip={labels.replaceLink}>
                    <Link />
                  </Button>
                }
              >
                <PopoverContent className="ext-embed-popover w-md max-w-[min(calc(100vw-2rem),28rem)] rounded-xl p-3 ring-0 border border-border/60">
                  <EmbedForm
                    initialKind={kind}
                    initialUrl={attrs.uri ?? undefined}
                    onSubmit={submit}
                  />
                </PopoverContent>
              </Popover>
              <DropdownMenu
                onOpenChange={setMoreOpen}
                open={moreOpen}
                trigger={
                  <Button size="icon-sm" tooltip={labels.embedOptions}>
                    <MoreHorizontal />
                  </Button>
                }
              >
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={duplicate}>
                    <Copy />
                    {labels.duplicate}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setMoreOpen(false);
                      updateAttributes({ width: "100%" });
                    }}
                  >
                    <Maximize2 />
                    {labels.fullWidth}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    danger
                    onClick={() => {
                      setMoreOpen(false);
                      deleteNode();
                    }}
                  >
                    <Trash2 />
                    {labels.deleteEmbed}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>,
            document.body,
          )
        : null}
    </>
  );
};

export const EmbedView = (props: ReactNodeViewProps) => {
  const { deleteNode, editor, updateAttributes } = props;
  const editable = useEditable(editor);
  const guarded = {
    ...props,
    deleteNode: () => {
      if (editor.isEditable) {
        deleteNode();
      }
    },
    editable,
    updateAttributes: (attributes: Record<string, unknown>) => {
      if (editor.isEditable) {
        updateAttributes(attributes);
      }
    },
  };
  const attrs = props.node.attrs as EmbedAttributes;
  const uri = attrs.uri && parseEmbedUrl(attrs.uri);
  if (uri && (resolveKind(attrs.node) !== "youtube" || getYouTubeId(uri))) {
    return <EmbedBlock {...guarded} uri={uri} />;
  }
  return editable ? <EmbedPlaceholder {...guarded} /> : null;
};
