import { z } from "zod";
import type { GoalCategory, GoalService, GoalStatus } from "../../domain/index.js";
import { GoalCategoryValues, GoalStatusValues } from "../../domain/index.js";
import { publicProcedure, router } from "./trpc.js";
import {
  bulkIdsInputSchema,
  descriptionSchema,
  extractPaginationInput,
  isoDateStringSchema,
  paginationInputFields,
  searchQuerySchema,
  serializePaginatedResult,
  titleSchema,
  uuidInputSchema,
  uuidSchema,
} from "./validation.js";

const goalStatusSchema = z.enum(GoalStatusValues);
const goalCategorySchema = z.enum(GoalCategoryValues);

const milestoneInputSchema = z.object({
  id: uuidSchema.optional(),
  title: titleSchema,
  completed: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

export function createGoalRouter(goalService: GoalService) {
  return router({
    list: publicProcedure
      .input(
        z
          .object({
            status: goalStatusSchema.optional(),
            category: goalCategorySchema.optional(),
            ...paginationInputFields,
            sortBy: z.enum(["updatedAt", "createdAt", "title", "targetDate"]).optional(),
          })
          .optional(),
      )
      .query(async ({ input }) => {
        const result = await goalService.list(
          {
            status: input?.status as GoalStatus | undefined,
            category: input?.category as GoalCategory | undefined,
          },
          extractPaginationInput(input),
        );
        return serializePaginatedResult(result);
      }),

    getById: publicProcedure.input(uuidInputSchema).query(async ({ input }) => {
      const goal = await goalService.findById(input.id);
      return goal ? goal.toJSON() : null;
    }),

    search: publicProcedure
      .input(
        z.object({
          query: searchQuerySchema,
          status: goalStatusSchema.optional(),
        }),
      )
      .query(async ({ input }) => {
        const goals = await goalService.search(input.query, input.status as GoalStatus | undefined);
        return goals.map((g) => g.toJSON());
      }),

    create: publicProcedure
      .input(
        z.object({
          title: titleSchema,
          description: descriptionSchema,
          status: goalStatusSchema.optional(),
          category: goalCategorySchema.optional(),
          targetDate: isoDateStringSchema.nullable().optional(),
          milestones: z.array(milestoneInputSchema).max(100).optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const goal = await goalService.create({
          title: input.title,
          description: input.description,
          status: input.status as GoalStatus | undefined,
          category: input.category as GoalCategory | undefined,
          targetDate: input.targetDate,
          milestones: input.milestones,
        });
        return goal.toJSON();
      }),

    update: publicProcedure
      .input(
        z.object({
          id: uuidSchema,
          title: titleSchema.optional(),
          description: descriptionSchema,
          status: goalStatusSchema.optional(),
          category: goalCategorySchema.optional(),
          targetDate: isoDateStringSchema.nullable().optional(),
          milestones: z.array(milestoneInputSchema).max(100).optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const goal = await goalService.update({
          id: input.id,
          title: input.title,
          description: input.description,
          status: input.status as GoalStatus | undefined,
          category: input.category as GoalCategory | undefined,
          targetDate: input.targetDate,
          milestones: input.milestones,
        });
        return goal.toJSON();
      }),

    delete: publicProcedure.input(uuidInputSchema).mutation(async ({ input }) => {
      const success = await goalService.delete({ id: input.id });
      return { success };
    }),

    toggleMilestone: publicProcedure
      .input(
        z.object({
          goalId: uuidSchema,
          milestoneId: uuidSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const goal = await goalService.toggleMilestone({
          goalId: input.goalId,
          milestoneId: input.milestoneId,
        });
        return goal.toJSON();
      }),

    bulkDelete: publicProcedure.input(bulkIdsInputSchema).mutation(async ({ input }) => {
      const count = await goalService.bulkDelete(input.ids);
      return { count };
    }),
  });
}
