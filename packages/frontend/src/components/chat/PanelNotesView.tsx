import { useNotes } from "../../hooks";
import type { NoteFormSchema } from "../../lib/validation";
import type { Note } from "../../types";
import { NOTE_EMPTY_STATE, NoteDialogs, NoteKanban, prefetchNoteForm } from "../notes";
import { useResourceModalState } from "../shared";
import { PanelResourceShell } from "./PanelResourceShell";

export function PanelNotesView() {
  const {
    notes,
    totalCount,
    isLoading,
    error,
    refetch,
    createNote,
    updateNote,
    moveNote,
    deleteNote: removeNote,
    isCreating,
    isUpdating,
    isDeleting,
  } = useNotes();

  const modal = useResourceModalState<Note, NoteFormSchema>({
    onCreate: createNote,
    onUpdate: updateNote,
    onDelete: removeNote,
    prefetchForm: prefetchNoteForm,
    prefetchTriggerReady: (!isLoading || Boolean(notes)) && !error,
  });

  return (
    <PanelResourceShell
      domain="notes"
      label="notes"
      items={notes}
      totalCount={totalCount}
      isLoading={isLoading}
      error={error}
      onRetry={() => {
        void refetch();
      }}
      onCreate={modal.openCreate}
      createButtonRef={modal.createButtonRef}
      emptyIcon={NOTE_EMPTY_STATE.icon}
      emptyTitle={NOTE_EMPTY_STATE.title}
      emptyDescription={NOTE_EMPTY_STATE.description}
      emptyCreateLabel={NOTE_EMPTY_STATE.createLabel}
      renderContent={(displayedNotes) => (
        <NoteKanban
          notes={displayedNotes}
          compact
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onCategoryChange={moveNote}
        />
      )}
      dialogs={
        <NoteDialogs
          createOpen={modal.createOpen}
          onCreateOpenChange={modal.setCreateOpen}
          onCreate={modal.handleCreate}
          isCreating={isCreating}
          editItem={modal.editItem}
          onCloseEdit={modal.closeEdit}
          onUpdate={modal.handleUpdate}
          isUpdating={isUpdating}
          deleteItem={modal.deleteItem}
          onCloseDelete={modal.closeDelete}
          onDelete={modal.handleDelete}
          isDeleting={isDeleting}
          fallbackFocus={modal.fallbackFocus}
        />
      }
    />
  );
}
