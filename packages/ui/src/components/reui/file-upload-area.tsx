import type { ReactNode } from "react";
import { UploadIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { FileUploadActions } from "@/hooks/use-file-upload";

export function FileUploadArea({
  actions,
  isDragging,
  title,
  inputLabel,
  hint,
  heading,
  children,
  disabled = false,
}: {
  actions: Pick<
    FileUploadActions,
    | "getInputProps"
    | "openFileDialog"
    | "handleDragEnter"
    | "handleDragLeave"
    | "handleDragOver"
    | "handleDrop"
  >;
  isDragging: boolean;
  title: string;
  inputLabel: string;
  hint: ReactNode;
  heading?: string;
  children?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={inputLabel}
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-dashed px-4 py-3 transition-colors",
        heading &&
          "items-center gap-4 bg-muted/25 px-5 py-7 text-center sm:py-9",
        isDragging && !disabled
          ? "border-primary bg-primary/5"
          : "border-muted-foreground/30",
      )}
      onDragEnter={actions.handleDragEnter}
      onDragLeave={actions.handleDragLeave}
      onDragOver={actions.handleDragOver}
      onDrop={actions.handleDrop}
    >
      <input
        {...actions.getInputProps({
          disabled,
          tabIndex: -1,
          "aria-label": inputLabel,
        })}
        className="sr-only"
      />
      <div
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-3",
          heading && "flex-col",
        )}
      >
        <div
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-full bg-muted",
            heading && "size-12 bg-primary/10 text-primary",
          )}
        >
          <UploadIcon aria-hidden="true" className="size-5" />
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-col",
            heading && "items-center gap-1",
          )}
        >
          {heading && <h2 className="text-base font-semibold">{heading}</h2>}
          <div
            className={cn(
              "flex flex-wrap items-center gap-x-1.5 text-sm",
              heading && "justify-center",
            )}
          >
            <span className="font-medium">{title}</span>
            <span className="text-muted-foreground">or</span>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0"
              disabled={disabled}
              onClick={actions.openFileDialog}
            >
              Browse files
            </Button>
          </div>
          <div
            className={cn(
              "flex flex-wrap items-center gap-2 text-xs text-muted-foreground",
              heading && "justify-center",
            )}
          >
            {hint}
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
