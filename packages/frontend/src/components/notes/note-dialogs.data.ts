import { FileText } from "lucide-react";
import type { NoteFormSchema } from "../../lib/validation";
import type { Note } from "../../types";
import { createPrefetchableLazy } from "../shared";

export const NOTE_EMPTY_STATE = {
  icon: FileText,
  title: "No notes yet",
  description:
    "Get started by creating your first note to keep track of your ideas and references.",
  createLabel: "Create Note",
} as const;

export function noteToFormData(note: Note): Partial<NoteFormSchema> {
  return {
    title: note.title,
    content: note.content,
    category: note.category,
    tags: note.tags.join(", "),
  };
}

export const { Component: LazyNoteForm, prefetch: prefetchNoteForm } = createPrefetchableLazy(
  () => import("./NoteForm"),
  (module) => module.NoteForm,
);
