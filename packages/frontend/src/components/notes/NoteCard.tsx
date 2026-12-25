import { memo, useCallback } from "react";
import { cn, timeAgo } from "../../lib/utils";
import type { Note } from "../../types";
import { CardActionPill, TagPillList } from "../shared";
import { NoteExcerpt } from "./NoteExcerpt";
import { CATEGORY_CONFIG } from "./note-card.data";
import { prefetchNoteForm } from "./note-dialogs.data";

export interface NoteCardProps {
  note: Note;
  onEdit?: (note: Note) => void;
  onDelete?: (note: Note) => void;
  onTagClick?: (tag: string) => void;
  activeTag?: string;
}

export const NoteCard = memo(function NoteCard({
  note,
  onEdit,
  onDelete,
  onTagClick,
  activeTag,
}: NoteCardProps) {
  const config = CATEGORY_CONFIG[note.category] ?? CATEGORY_CONFIG.general;
  const CategoryIcon = config.icon;

  const handleEdit = useCallback(() => {
    onEdit?.(note);
  }, [onEdit, note]);

  const handleDelete = useCallback(() => {
    onDelete?.(note);
  }, [onDelete, note]);

  return (
    <div className="group relative flex flex-col h-full p-3.5 sm:p-4 rounded-2xl bg-white border border-gray-200 hover:border-gray-300 hover:shadow-[0_4px_12px_rgba(0,0,0,0.05)] transition-[border-color,box-shadow,transform] duration-200 break-inside-avoid min-w-0">
      <div className="flex items-start justify-between gap-2 mb-3 min-w-0 z-[2] sm:z-auto">
        <div className={cn("rounded-xl shrink-0 p-2", config.color)}>
          <CategoryIcon className="h-4 w-4" aria-hidden="true" />
        </div>

        <CardActionPill
          resourceNoun="note"
          itemTitle={note.title}
          onEdit={onEdit ? handleEdit : undefined}
          onDelete={onDelete ? handleDelete : undefined}
          onEditIntent={onEdit ? prefetchNoteForm : undefined}
        />
      </div>

      <div className="relative flex flex-col flex-1 min-w-0">
        <h3 className="font-semibold text-ink leading-snug text-[15px] mb-1.5 break-words min-w-0">
          {onEdit ? (
            <button
              type="button"
              onClick={handleEdit}
              onPointerEnter={prefetchNoteForm}
              onFocus={prefetchNoteForm}
              className="text-left w-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-text after:absolute after:inset-0 after:z-[1] after:content-[''] break-words"
            >
              {note.title}
            </button>
          ) : (
            note.title
          )}
        </h3>
        <NoteExcerpt content={note.content} className="flex-1 mb-4" />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-2 mt-auto pt-2 border-t border-gray-100 min-w-0">
        <div className="text-[11px] text-gray-500 tabular-nums shrink-0 whitespace-nowrap">
          {timeAgo(note.updatedAt || note.createdAt)}
        </div>

        <TagPillList tags={note.tags ?? []} onTagClick={onTagClick} activeTag={activeTag} />
      </div>
    </div>
  );
});
