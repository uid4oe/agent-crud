import { useCallback, useMemo } from "react";
import type { Note, NoteCategory } from "../../types";
import { KanbanBoard } from "../shared";
import { NoteCard } from "./NoteCard";
import { COLUMNS } from "./note-kanban.data";

interface NoteKanbanProps {
  notes: Note[];
  onEdit: (note: Note) => void;
  onDelete: (note: Note) => void;
  onCategoryChange?: (noteId: string, nextCategory: NoteCategory) => void;
  onTagClick?: (tag: string) => void;
  activeTag?: string;
  compact?: boolean;
}

const getNoteCategory = (note: Note) => note.category;
const getNoteId = (note: Note) => note.id;
const getNoteTitle = (note: Note) => note.title;

export function NoteKanban({
  notes,
  onEdit,
  onDelete,
  onCategoryChange,
  onTagClick,
  activeTag,
  compact = false,
}: NoteKanbanProps) {
  const handleItemMoved = useMemo(
    () =>
      onCategoryChange
        ? (note: Note, _from: NoteCategory, to: NoteCategory) => onCategoryChange(note.id, to)
        : undefined,
    [onCategoryChange],
  );

  const renderNote = useCallback(
    (note: Note) => (
      <NoteCard
        note={note}
        onEdit={onEdit}
        onDelete={onDelete}
        onTagClick={onTagClick}
        activeTag={activeTag}
      />
    ),
    [onEdit, onDelete, onTagClick, activeTag],
  );

  return (
    <KanbanBoard
      items={notes}
      columns={COLUMNS}
      getColumnKey={getNoteCategory}
      getItemKey={getNoteId}
      getItemLabel={getNoteTitle}
      compact={compact}
      renderItem={renderNote}
      onItemMoved={handleItemMoved}
      layout="rows"
    />
  );
}
