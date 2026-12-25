import { Check, Copy, Loader2 } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect } from "react";
import { useCopyFeedback } from "../../hooks";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

export const FIELD_ERROR_CLASS = "ring-2 ring-red-500 focus:ring-red-500 bg-red-50/30";

interface EntityFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  isLoading?: boolean;
  isEditing?: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  getMarkdown?: () => string;
  fallbackFocus?: OverlayFocusTarget;
  children: ReactNode;
}

export function EntityFormDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  isLoading,
  isEditing = false,
  onSubmit,
  getMarkdown,
  fallbackFocus,
  children,
}: EntityFormDialogProps) {
  const { status: copyStatus, copy, reset: resetCopy } = useCopyFeedback();

  useEffect(() => {
    if (!open) {
      resetCopy();
    }
  }, [open, resetCopy]);

  const showCopyMarkdown = Boolean(isEditing && getMarkdown);

  return (
    <Dialog
      open={open}
      dismissible={!isLoading}
      onOpenChange={onOpenChange}
      fallbackFocus={fallbackFocus}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4 mt-4">
          <fieldset
            disabled={Boolean(isLoading)}
            className="space-y-4 min-w-0 border-0 p-0 m-0 disabled:opacity-75"
          >
            {children}
          </fieldset>
          <DialogFooter className={cn(showCopyMarkdown && "flex-wrap items-center")}>
            {showCopyMarkdown && (
              <>
                <span className="sr-only" aria-live="polite" aria-atomic="true">
                  {copyStatus === "copied"
                    ? "Markdown copied to clipboard"
                    : copyStatus === "failed"
                      ? "Failed to copy Markdown"
                      : ""}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (getMarkdown) {
                      void copy(getMarkdown());
                    }
                  }}
                  disabled={isLoading}
                  className="mr-auto text-gray-600 hover:text-ink"
                >
                  {copyStatus === "copied" ? (
                    <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  )}
                  {copyStatus === "copied"
                    ? "Copied"
                    : copyStatus === "failed"
                      ? "Copy failed"
                      : "Copy Markdown"}
                </Button>
              </>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading && <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />}
              {isLoading ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
