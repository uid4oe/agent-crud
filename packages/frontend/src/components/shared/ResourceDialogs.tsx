import { type ComponentType, Suspense, useCallback, useMemo } from "react";
import { escapeCssAttr } from "../../lib/dom";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { DeleteDialog } from "../feedback/DeleteDialog";

export interface ResourceFormComponentProps<TFormData> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: TFormData) => void | Promise<void>;
  initialData?: Partial<TFormData>;
  title: string;
  isLoading?: boolean;
  fallbackFocus?: OverlayFocusTarget;
}

export interface ResourceDialogsBaseProps<TItem extends { id: string; title: string }, TFormData> {
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
  onCreate: (data: TFormData) => void | Promise<void>;
  isCreating: boolean;
  editItem: TItem | null;
  onCloseEdit: () => void;
  onUpdate: (data: TFormData) => void | Promise<void>;
  isUpdating: boolean;
  deleteItem: TItem | null;
  onCloseDelete: () => void;
  onDelete: () => void | Promise<void>;
  isDeleting: boolean;
  fallbackFocus: OverlayFocusTarget;
}

interface ResourceDialogsProps<TItem extends { id: string; title: string }, TFormData>
  extends ResourceDialogsBaseProps<TItem, TFormData> {
  FormComponent: ComponentType<ResourceFormComponentProps<TFormData>>;
  toFormData: (item: TItem) => Partial<TFormData>;
  resourceType: string;
  createTitle: string;
  editTitle: string;
}

export function ResourceDialogs<TItem extends { id: string; title: string }, TFormData>({
  FormComponent,
  toFormData,
  resourceType,
  createTitle,
  editTitle,
  createOpen,
  onCreateOpenChange,
  onCreate,
  isCreating,
  editItem,
  onCloseEdit,
  onUpdate,
  isUpdating,
  deleteItem,
  onCloseDelete,
  onDelete,
  isDeleting,
  fallbackFocus,
}: ResourceDialogsProps<TItem, TFormData>) {
  const editInitialData = useMemo(
    () => (editItem ? toFormData(editItem) : undefined),
    [editItem, toFormData],
  );

  const editItemId = editItem?.id ?? null;
  const editFallbackFocus = useCallback((): HTMLElement | null => {
    if (editItemId && typeof document !== "undefined") {
      const editButton = document.querySelector<HTMLElement>(
        `[data-entity-id="${escapeCssAttr(editItemId)}"] button[aria-label^="Edit "]`,
      );
      if (editButton && editButton.isConnected && !editButton.hasAttribute("disabled")) {
        return editButton;
      }
    }
    if (!fallbackFocus) return null;
    return typeof fallbackFocus === "function" ? fallbackFocus() : fallbackFocus;
  }, [editItemId, fallbackFocus]);

  return (
    <>
      {(createOpen || Boolean(editItem)) && (
        <Suspense fallback={null}>
          {createOpen && (
            <FormComponent
              open={createOpen}
              onOpenChange={onCreateOpenChange}
              onSubmit={onCreate}
              title={createTitle}
              isLoading={isCreating}
              fallbackFocus={fallbackFocus}
            />
          )}

          {editItem && (
            <FormComponent
              key={editItem.id}
              open={Boolean(editItem)}
              onOpenChange={(open) => !open && onCloseEdit()}
              onSubmit={onUpdate}
              initialData={editInitialData}
              title={editTitle}
              isLoading={isUpdating}
              fallbackFocus={editFallbackFocus}
            />
          )}
        </Suspense>
      )}

      <DeleteDialog
        open={Boolean(deleteItem)}
        onClose={onCloseDelete}
        onConfirm={onDelete}
        isLoading={isDeleting}
        resourceType={resourceType}
        resourceName={deleteItem?.title}
        fallbackFocus={fallbackFocus}
      />
    </>
  );
}
