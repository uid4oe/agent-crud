import { useCallback, useEffect, useRef, useState } from "react";

export interface UseResourceModalStateOptions<TFormData> {
  onCreate: (data: TFormData) => Promise<unknown>;
  onUpdate: (id: string, data: TFormData) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
  prefetchForm?: () => void;
  prefetchTriggerReady?: boolean;
}

export function useResourceModalState<TItem extends { id: string }, TFormData>({
  onCreate,
  onUpdate,
  onDelete,
  prefetchForm,
  prefetchTriggerReady = true,
}: UseResourceModalStateOptions<TFormData>) {
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editItem, setEditItem] = useState<TItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<TItem | null>(null);

  const openCreate = useCallback(() => {
    setCreateOpen(true);
  }, []);

  const closeEdit = useCallback(() => {
    setEditItem(null);
  }, []);

  const closeDelete = useCallback(() => {
    setDeleteItem(null);
  }, []);

  const handleCreate = useCallback(
    async (data: TFormData) => {
      try {
        await onCreate(data);
        setCreateOpen(false);
      } catch {
        // Error toast is handled by the domain hook; keep dialog open so edits are preserved
      }
    },
    [onCreate],
  );

  const handleUpdate = useCallback(
    async (data: TFormData) => {
      if (!editItem) return;
      try {
        await onUpdate(editItem.id, data);
        setEditItem(null);
      } catch {
        // Error toast is handled by the domain hook; keep dialog open
      }
    },
    [editItem, onUpdate],
  );

  const handleDelete = useCallback(async () => {
    if (!deleteItem) return;
    try {
      await onDelete(deleteItem.id);
      setDeleteItem(null);
    } catch {
      // Error toast is handled by the domain hook; keep dialog open
    }
  }, [deleteItem, onDelete]);

  const fallbackFocus = useCallback(
    () => createButtonRef.current ?? document.getElementById("main-content"),
    [],
  );

  useEffect(() => {
    if (!prefetchForm || !prefetchTriggerReady) return;
    const button = createButtonRef.current;
    if (!button) return;

    const triggerPrefetch = () => {
      prefetchForm();
    };
    button.addEventListener("pointerenter", triggerPrefetch, { passive: true, once: true });
    button.addEventListener("focus", triggerPrefetch, { passive: true, once: true });
    return () => {
      button.removeEventListener("pointerenter", triggerPrefetch);
      button.removeEventListener("focus", triggerPrefetch);
    };
  }, [prefetchForm, prefetchTriggerReady]);

  return {
    createButtonRef,
    createOpen,
    setCreateOpen,
    openCreate,
    editItem,
    setEditItem,
    closeEdit,
    deleteItem,
    setDeleteItem,
    closeDelete,
    handleCreate,
    handleUpdate,
    handleDelete,
    fallbackFocus,
  };
}
