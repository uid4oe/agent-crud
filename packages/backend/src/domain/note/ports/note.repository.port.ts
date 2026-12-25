import type { PaginatedResult, PaginationInput } from "../../shared/types.js";
import type { Note } from "../entities/note.entity.js";
import type { CreateNoteProps, ListNotesInput, NoteCategory, UpdateNoteProps } from "../types.js";

export interface NoteRepositoryPort {
  findAll(pagination?: PaginationInput, filters?: ListNotesInput): Promise<PaginatedResult<Note>>;

  findById(id: string): Promise<Note | null>;

  search(query: string, category?: NoteCategory): Promise<Note[]>;

  create(props: CreateNoteProps): Promise<Note>;

  update(id: string, props: UpdateNoteProps): Promise<Note | null>;

  delete(id: string): Promise<boolean>;

  getAllTags(): Promise<string[]>;

  bulkUpdate(ids: string[], props: UpdateNoteProps): Promise<number>;

  bulkDelete(ids: string[]): Promise<number>;
}
