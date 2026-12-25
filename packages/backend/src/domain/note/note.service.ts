import {
  fetchAllPages,
  NoteNotFoundError,
  NoteTitleRequiredError,
  normalizeTags,
} from "../shared/index.js";
import type { PaginatedResult, PaginationInput } from "../shared/types.js";
import type { Note } from "./entities/note.entity.js";
import type { NoteRepositoryPort } from "./ports/note.repository.port.js";
import type {
  CreateNoteInput,
  DeleteNoteInput,
  ListNotesInput,
  NoteCategory,
  UpdateNoteInput,
} from "./types.js";

function normalizeFilters(input: ListNotesInput): ListNotesInput | undefined {
  const filters: ListNotesInput = {};
  if (input.category !== undefined) filters.category = input.category;
  if (input.tag !== undefined) filters.tag = input.tag;
  return Object.keys(filters).length > 0 ? filters : undefined;
}

export class NoteService {
  constructor(private readonly noteRepository: NoteRepositoryPort) {}

  async list(
    input: ListNotesInput = {},
    pagination?: PaginationInput,
  ): Promise<PaginatedResult<Note>> {
    const filters = normalizeFilters(input);
    return filters
      ? this.noteRepository.findAll(pagination, filters)
      : this.noteRepository.findAll(pagination);
  }

  async listAll(input: ListNotesInput = {}): Promise<Note[]> {
    const filters = normalizeFilters(input);
    return fetchAllPages((pagination) =>
      filters
        ? this.noteRepository.findAll(pagination, filters)
        : this.noteRepository.findAll(pagination),
    );
  }

  async findById(id: string): Promise<Note | null> {
    return this.noteRepository.findById(id);
  }

  async create(input: CreateNoteInput): Promise<Note> {
    if (!input.title || input.title.trim().length === 0) {
      throw new NoteTitleRequiredError();
    }

    return this.noteRepository.create({
      title: input.title.trim(),
      content: input.content ?? "",
      category: input.category ?? "general",
      tags: normalizeTags(input.tags ?? []),
    });
  }

  async update(input: UpdateNoteInput): Promise<Note> {
    const updateProps: {
      title?: string;
      content?: string;
      category?: NoteCategory;
      tags?: string[];
    } = {};

    if (input.title !== undefined) {
      if (input.title.trim().length === 0) {
        throw new NoteTitleRequiredError();
      }
      updateProps.title = input.title.trim();
    }

    if (input.content !== undefined) {
      updateProps.content = input.content;
    }

    if (input.category !== undefined) {
      updateProps.category = input.category;
    }

    if (input.tags !== undefined) {
      updateProps.tags = normalizeTags(input.tags);
    }

    const note = await this.noteRepository.update(input.id, updateProps);
    if (!note) {
      throw new NoteNotFoundError(input.id);
    }

    return note;
  }

  async delete(input: DeleteNoteInput): Promise<boolean> {
    const deleted = await this.noteRepository.delete(input.id);
    if (!deleted) {
      throw new NoteNotFoundError(input.id);
    }

    return true;
  }

  async search(query: string, category?: NoteCategory): Promise<Note[]> {
    return this.noteRepository.search(query, category);
  }

  async getAllTags(): Promise<string[]> {
    return this.noteRepository.getAllTags();
  }

  async bulkUpdate(ids: string[], props: { category?: NoteCategory }): Promise<number> {
    return this.noteRepository.bulkUpdate(ids, props);
  }

  async bulkDelete(ids: string[]): Promise<number> {
    return this.noteRepository.bulkDelete(ids);
  }
}
