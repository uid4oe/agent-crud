import { FunctionTool } from "@google/adk";
import { z } from "zod";
import {
  type NoteCategory,
  NoteCategoryValues,
  type NoteService,
} from "../../../../domain/index.js";
import {
  assertValidUuid,
  params,
  safeExecute,
  type ToolArgs,
  toolNoteContentSchema,
  toolSearchQuerySchema,
  toolTagSchema,
  toolTagsSchema,
  toolTitleSchema,
  uuidArgSchema,
} from "./tool-helpers.js";

export function createNoteTools(noteService: NoteService): FunctionTool[] {
  const listNotes = new FunctionTool({
    name: "list_notes",
    description: "List all notes, optionally filtered by category or tag",
    parameters: params(
      z.object({
        category: z
          .enum(NoteCategoryValues)
          .optional()
          .describe("Optional filter by category: general, idea, reference, meeting, or personal"),
        tag: toolTagSchema.optional().describe("Optional filter by tag"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { category, tag } = args as {
        category?: NoteCategory;
        tag?: string;
      };

      const result = await noteService.list({ category, tag });
      const notes = result.data;

      if (notes.length === 0) {
        if (category && tag) {
          return `No notes found with category "${category}" and tag "${tag}"`;
        }
        if (category) {
          return `No notes found with category "${category}"`;
        }
        if (tag) {
          return `No notes found with tag "${tag}"`;
        }
        return "No notes found in the system";
      }

      return JSON.stringify(
        notes.map((n) => n.toJSON()),
        null,
        2,
      );
    }),
  });

  const getNoteById = new FunctionTool({
    name: "get_note_by_id",
    description: "Get a specific note by its ID to view full details",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the note to retrieve"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const note = await noteService.findById(id);
      if (!note) {
        return `Note with ID "${id}" not found`;
      }
      return JSON.stringify(note.toJSON(), null, 2);
    }),
  });

  const searchNotes = new FunctionTool({
    name: "search_notes",
    description: "Search notes by keyword in title or content",
    parameters: params(
      z.object({
        query: toolSearchQuerySchema.describe("Search term to find in note title or content"),
        category: z
          .enum(NoteCategoryValues)
          .optional()
          .describe("Optional filter by category: general, idea, reference, meeting, or personal"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { query, category } = args as {
        query: string;
        category?: NoteCategory;
      };
      const notes = await noteService.search(query, category);

      if (notes.length === 0) {
        return `No notes found matching "${query}"${category ? ` with category "${category}"` : ""}`;
      }

      return JSON.stringify(
        notes.map((n) => n.toJSON()),
        null,
        2,
      );
    }),
  });

  const getNoteStatistics = new FunctionTool({
    name: "get_note_statistics",
    description: "Get statistics about notes: total count, counts by category, and all tags",
    parameters: params(z.object({})),
    execute: safeExecute(async () => {
      const [allNotes, allTags] = await Promise.all([
        noteService.listAll(),
        noteService.getAllTags(),
      ]);

      const stats = {
        total: allNotes.length,
        byCategory: {
          general: allNotes.filter((n) => n.category === "general").length,
          idea: allNotes.filter((n) => n.category === "idea").length,
          reference: allNotes.filter((n) => n.category === "reference").length,
          meeting: allNotes.filter((n) => n.category === "meeting").length,
          personal: allNotes.filter((n) => n.category === "personal").length,
        },
        allTags,
        recentNotes: [...allNotes]
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 5)
          .map((n) => ({
            title: n.title,
            category: n.category,
            tags: n.tags,
            createdAt: n.createdAt,
          })),
      };

      return JSON.stringify(stats, null, 2);
    }),
  });

  const createNote = new FunctionTool({
    name: "create_note",
    description: "Create a new note",
    parameters: params(
      z.object({
        title: toolTitleSchema.describe("The title of the note"),
        content: toolNoteContentSchema.describe("The content/body of the note"),
        category: z
          .enum(NoteCategoryValues)
          .optional()
          .describe(
            "Category of the note: general, idea, reference, meeting, or personal (defaults to general)",
          ),
        tags: toolTagsSchema.optional().describe("Optional list of tags for the note"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { title, content, category, tags } = args as {
        title: string;
        content: string;
        category?: NoteCategory;
        tags?: string[];
      };
      const note = await noteService.create({
        title,
        content,
        category: category || "general",
        tags: tags || [],
      });
      return JSON.stringify(note.toJSON(), null, 2);
    }),
  });

  const updateNote = new FunctionTool({
    name: "update_note",
    description: "Update an existing note",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the note to update"),
        title: toolTitleSchema.optional().describe("New title for the note"),
        content: toolNoteContentSchema.optional().describe("New content for the note"),
        category: z
          .enum(NoteCategoryValues)
          .optional()
          .describe("New category: general, idea, reference, meeting, or personal"),
        tags: toolTagsSchema
          .optional()
          .describe(
            "Complete list of tags (replaces ALL existing tags). To add a tag, include all current tags plus the new one. To remove a tag, include all current tags except the removed one.",
          ),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const { title, content, category, tags } = args as {
        title?: string;
        content?: string;
        category?: NoteCategory;
        tags?: string[];
      };
      const updated = await noteService.update({
        id,
        ...(title !== undefined && { title }),
        ...(content !== undefined && { content }),
        ...(category !== undefined && { category }),
        ...(tags !== undefined && { tags }),
      });
      return JSON.stringify(updated.toJSON(), null, 2);
    }),
  });

  const deleteNote = new FunctionTool({
    name: "delete_note",
    description: "Delete a note by ID",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the note to delete"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const note = await noteService.findById(id);
      if (!note) {
        return `Note with ID "${id}" not found`;
      }

      await noteService.delete({ id });
      return `Note "${note.title}" (${id}) deleted successfully`;
    }),
  });

  const getAllTags = new FunctionTool({
    name: "get_all_tags",
    description: "Get a list of all unique tags used across all notes",
    parameters: params(z.object({})),
    execute: safeExecute(async () => {
      const tags = await noteService.getAllTags();
      if (tags.length === 0) {
        return "No tags found. Notes don't have any tags yet.";
      }
      return JSON.stringify({ tags, count: tags.length }, null, 2);
    }),
  });

  return [
    listNotes,
    getNoteById,
    searchNotes,
    getNoteStatistics,
    createNote,
    updateNote,
    deleteNote,
    getAllTags,
  ];
}
