import { AlertTriangle, Loader2 } from "lucide-react";
import { useId } from "react";
import { useSubmitGuard } from "../../hooks";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

interface DeleteDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  isLoading: boolean;
  resourceType: string;
  resourceName?: string;
  fallbackFocus?: OverlayFocusTarget;
}

export function DeleteDialog({
  open,
  onClose,
  onConfirm,
  isLoading,
  resourceType,
  resourceName,
  fallbackFocus,
}: DeleteDialogProps) {
  const descriptionId = useId();
  const runGuardedSubmit = useSubmitGuard({ open, isLoading });

  const handleConfirm = () => {
    runGuardedSubmit(onConfirm);
  };

  const trimmedName = resourceName?.trim();

  return (
    <Dialog
      open={open}
      dismissible={!isLoading}
      fallbackFocus={fallbackFocus}
      onOpenChange={(o) => !o && !isLoading && onClose()}
    >
      <DialogContent size="sm" aria-describedby={descriptionId}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <div className="bg-red-50 p-2 rounded-full shrink-0">
              <AlertTriangle className="h-6 w-6 text-red-600" aria-hidden="true" />
            </div>
            Delete {resourceType}
          </DialogTitle>
        </DialogHeader>
        <p
          id={descriptionId}
          className="text-[15px] leading-relaxed text-gray-600 mb-2 break-words"
        >
          {trimmedName ? (
            <>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-gray-900 break-words">"{trimmedName}"</span>? This
              action cannot be undone.
            </>
          ) : (
            <>
              Are you sure you want to delete this {resourceType.toLowerCase()}? This action cannot
              be undone.
            </>
          )}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={handleConfirm} disabled={isLoading}>
            {isLoading && <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />}
            {isLoading ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
