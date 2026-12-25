import { NOTE_CATEGORY_LABELS } from "../../config/constants";
import type { NoteCategory } from "../../types";
import type { KanbanColumn } from "../shared";

export const COLUMNS: KanbanColumn<NoteCategory>[] = [
  {
    key: "general",
    label: NOTE_CATEGORY_LABELS.general,
    emptyText: "No general notes",
    color: "bg-gray-50",
  },
  {
    key: "idea",
    label: "Ideas",
    emptyText: "No ideas yet",
    color: "bg-amber-50/50",
  },
  {
    key: "reference",
    label: NOTE_CATEGORY_LABELS.reference,
    emptyText: "No references",
    color: "bg-purple-50/50",
  },
  {
    key: "meeting",
    label: NOTE_CATEGORY_LABELS.meeting,
    emptyText: "No meeting notes",
    color: "bg-blue-50/50",
  },
  {
    key: "personal",
    label: NOTE_CATEGORY_LABELS.personal,
    emptyText: "No personal notes",
    color: "bg-emerald-50/50",
  },
];
