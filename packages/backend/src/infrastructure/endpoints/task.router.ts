import { z } from "zod";
import type { TaskPriority, TaskService, TaskStatus } from "../../domain/index.js";
import { TaskPriorityValues, TaskStatusValues } from "../../domain/index.js";
import { publicProcedure, router } from "./trpc.js";
import {
  bulkIdsInputSchema,
  bulkIdsSchema,
  descriptionSchema,
  extractPaginationInput,
  isoDateStringSchema,
  paginationInputFields,
  searchQuerySchema,
  serializePaginatedResult,
  tagSchema,
  tagsSchema,
  titleSchema,
  uuidInputSchema,
  uuidSchema,
} from "./validation.js";

const taskStatusSchema = z.enum(TaskStatusValues);
const taskPrioritySchema = z.enum(TaskPriorityValues);

export function createTaskRouter(taskService: TaskService) {
  return router({
    list: publicProcedure
      .input(
        z
          .object({
            status: taskStatusSchema.optional(),
            priority: taskPrioritySchema.optional(),
            tag: tagSchema.optional(),
            ...paginationInputFields,
            sortBy: z.enum(["updatedAt", "createdAt", "title", "priority", "dueDate"]).optional(),
          })
          .optional(),
      )
      .query(async ({ input }) => {
        const result = await taskService.list(
          {
            status: input?.status as TaskStatus | undefined,
            priority: input?.priority as TaskPriority | undefined,
            tag: input?.tag,
          },
          extractPaginationInput(input),
        );
        return serializePaginatedResult(result);
      }),

    getById: publicProcedure.input(uuidInputSchema).query(async ({ input }) => {
      const task = await taskService.findById(input.id);
      return task ? task.toJSON() : null;
    }),

    search: publicProcedure
      .input(
        z.object({
          query: searchQuerySchema,
          status: taskStatusSchema.optional(),
        }),
      )
      .query(async ({ input }) => {
        const tasks = await taskService.search(input.query, input.status as TaskStatus | undefined);
        return tasks.map((t) => t.toJSON());
      }),

    create: publicProcedure
      .input(
        z.object({
          title: titleSchema,
          description: descriptionSchema,
          status: taskStatusSchema.optional(),
          priority: taskPrioritySchema.optional(),
          dueDate: isoDateStringSchema.nullable().optional(),
          tags: tagsSchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const task = await taskService.create({
          title: input.title,
          description: input.description,
          status: input.status as TaskStatus | undefined,
          priority: input.priority as TaskPriority | undefined,
          dueDate: input.dueDate,
          tags: input.tags,
        });
        return task.toJSON();
      }),

    update: publicProcedure
      .input(
        z.object({
          id: uuidSchema,
          title: titleSchema.optional(),
          description: descriptionSchema,
          status: taskStatusSchema.optional(),
          priority: taskPrioritySchema.optional(),
          dueDate: isoDateStringSchema.nullable().optional(),
          tags: tagsSchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const task = await taskService.update({
          id: input.id,
          title: input.title,
          description: input.description,
          status: input.status as TaskStatus | undefined,
          priority: input.priority as TaskPriority | undefined,
          dueDate: input.dueDate,
          tags: input.tags,
        });
        return task.toJSON();
      }),

    delete: publicProcedure.input(uuidInputSchema).mutation(async ({ input }) => {
      const success = await taskService.delete({ id: input.id });
      return { success };
    }),

    bulkUpdate: publicProcedure
      .input(
        z.object({
          ids: bulkIdsSchema,
          status: taskStatusSchema.optional(),
          priority: taskPrioritySchema.optional(),
          dueDate: isoDateStringSchema.nullable().optional(),
          tags: tagsSchema.optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const count = await taskService.bulkUpdate(input.ids, {
          status: input.status as TaskStatus | undefined,
          priority: input.priority as TaskPriority | undefined,
          dueDate: input.dueDate,
          tags: input.tags,
        });
        return { count };
      }),

    bulkDelete: publicProcedure.input(bulkIdsInputSchema).mutation(async ({ input }) => {
      const count = await taskService.bulkDelete(input.ids);
      return { count };
    }),
  });
}
