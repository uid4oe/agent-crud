import { z } from "zod";
import type { NoteCategory, NoteService } from "../../domain/index.js";
import { NoteCategoryValues } from "../../domain/index.js";
import { publicProcedure, router } from "./trpc.js";
import {
  bulkIdsInputSchema,
  bulkIdsSchema,
  extractPaginationInput,
  noteContentSchema,
  paginationInputFields,
  searchQuerySchema,
  serializePaginatedResult,
  tagSchema,
  tagsSchema,
  titleSchema,
  uuidInputSchema,
  uuidSchema,
} from "./validation.js";

const noteCategorySchema = z.enum(NoteCategoryValues);

export function createNoteRouter(noteService: NoteService) {
  return router({
    list: publicProcedure
      .input(
        z
          .object({
            category: noteCategorySchema.optional(),
            tag: tagSchema.optional(),
            ...paginationInputFields,
            sortBy: z.enum(["updatedAt", "createdAt", "title"]).optional(),
          })
          .optional(),
      )
      .query(async ({ input }) => {
        const result = await noteService.list(
          {
            category: input?.category as NoteCategory | undefined,
            tag: input?.tag,
          },
          extractPaginationInput(input),
        );
        return serializePaginatedResult(result);
      }),

    getById: publicProcedure.input(uuidInputSchema).query(async ({ input }) => {
      const note = await noteService.findById(input.id);
      return note ? note.toJSON() : null;
    }),

    search: publicProcedure
      .input(
        z.object({
          query: searchQuerySchema,
          category: noteCategorySchema.optional(),
        }),
      )
      .query(async ({ input }) => {
        const notes = await noteService.search(
          input.query,
          input.category as NoteCategory | undefined,
        );
        return notes.map((n) => n.toJSON());
      }),

    create: publicProcedure
      .input(
        z.object({
          title: titleSchema,
          content: noteContentSchema,
          category: noteCategorySchema.optional(),
          tags: tagsSchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const note = await noteService.create({
          title: input.title,
          content: input.content,
          category: input.category as NoteCategory | undefined,
          tags: input.tags,
        });
        return note.toJSON();
      }),

    update: publicProcedure
      .input(
        z.object({
          id: uuidSchema,
          title: titleSchema.optional(),
          content: noteContentSchema.optional(),
          category: noteCategorySchema.optional(),
          tags: tagsSchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const note = await noteService.update({
          id: input.id,
          title: input.title,
          content: input.content,
          category: input.category as NoteCategory | undefined,
          tags: input.tags,
        });
        return note.toJSON();
      }),

    delete: publicProcedure.input(uuidInputSchema).mutation(async ({ input }) => {
      const success = await noteService.delete({ id: input.id });
      return { success };
    }),

    getAllTags: publicProcedure.query(async () => {
      return noteService.getAllTags();
    }),

    bulkUpdate: publicProcedure
      .input(
        z.object({
          ids: bulkIdsSchema,
          category: noteCategorySchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const count = await noteService.bulkUpdate(input.ids, {
          category: input.category as NoteCategory | undefined,
        });
        return { count };
      }),

    bulkDelete: publicProcedure.input(bulkIdsInputSchema).mutation(async ({ input }) => {
      const count = await noteService.bulkDelete(input.ids);
      return { count };
    }),
  });
}
