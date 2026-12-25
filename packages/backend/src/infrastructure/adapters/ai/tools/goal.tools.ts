import { FunctionTool } from "@google/adk";
import { z } from "zod";
import {
  type GoalCategory,
  GoalCategoryValues,
  type GoalService,
  type GoalStatus,
  GoalStatusValues,
} from "../../../../domain/index.js";
import {
  assertValidUuid,
  params,
  safeExecute,
  type ToolArgs,
  toolDateSchema,
  toolDescriptionSchema,
  toolSearchQuerySchema,
  toolTitleSchema,
  uuidArgSchema,
} from "./tool-helpers.js";

export function createGoalTools(goalService: GoalService): FunctionTool[] {
  const listGoals = new FunctionTool({
    name: "list_goals",
    description: "List all goals, optionally filtered by status or category",
    parameters: params(
      z.object({
        status: z
          .enum(GoalStatusValues)
          .optional()
          .describe("Optional filter by status: active, completed, or abandoned"),
        category: z.enum(GoalCategoryValues).optional().describe("Optional filter by category"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { status, category } = args as {
        status?: GoalStatus;
        category?: GoalCategory;
      };

      const result = await goalService.list({ status, category });
      const goals = result.data;

      if (goals.length === 0) {
        if (status && category) {
          return `No goals found with status "${status}" and category "${category}"`;
        }
        if (status) return `No goals found with status "${status}"`;
        if (category) return `No goals found with category "${category}"`;
        return "No goals found in the system";
      }

      return JSON.stringify(
        goals.map((g) => g.toJSON()),
        null,
        2,
      );
    }),
  });

  const getGoalById = new FunctionTool({
    name: "get_goal_by_id",
    description: "Get a specific goal by its ID to view full details and milestones",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the goal to retrieve"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const goal = await goalService.findById(id);
      if (!goal) return `Goal with ID "${id}" not found`;
      return JSON.stringify(goal.toJSON(), null, 2);
    }),
  });

  const searchGoals = new FunctionTool({
    name: "search_goals",
    description: "Search goals by keyword in title, description, or milestone titles",
    parameters: params(
      z.object({
        query: toolSearchQuerySchema.describe(
          "Search term to find in goal title, description, or milestone titles",
        ),
        status: z.enum(GoalStatusValues).optional().describe("Optional filter by status"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { query, status } = args as { query: string; status?: GoalStatus };
      const goals = await goalService.search(query, status);

      if (goals.length === 0) {
        return `No goals found matching "${query}"${status ? ` with status "${status}"` : ""}`;
      }

      return JSON.stringify(
        goals.map((g) => g.toJSON()),
        null,
        2,
      );
    }),
  });

  const getGoalStatistics = new FunctionTool({
    name: "get_goal_statistics",
    description:
      "Get statistics about goals: total count, counts by status and category, overall progress",
    parameters: params(z.object({})),
    execute: safeExecute(async () => {
      const allGoals = await goalService.listAll();

      const stats = {
        total: allGoals.length,
        byStatus: {
          active: allGoals.filter((g) => g.status === "active").length,
          completed: allGoals.filter((g) => g.status === "completed").length,
          abandoned: allGoals.filter((g) => g.status === "abandoned").length,
        },
        byCategory: {
          fitness: allGoals.filter((g) => g.category === "fitness").length,
          nutrition: allGoals.filter((g) => g.category === "nutrition").length,
          mindfulness: allGoals.filter((g) => g.category === "mindfulness").length,
          sleep: allGoals.filter((g) => g.category === "sleep").length,
          other: allGoals.filter((g) => g.category === "other").length,
        },
        milestoneProgress: allGoals.map((g) => ({
          title: g.title,
          ...g.progress,
        })),
      };

      return JSON.stringify(stats, null, 2);
    }),
  });

  const createGoal = new FunctionTool({
    name: "create_goal",
    description: "Create a new goal with optional milestones",
    parameters: params(
      z.object({
        title: toolTitleSchema.describe("The title of the goal"),
        description: toolDescriptionSchema.optional().describe("Detailed description of the goal"),
        category: z.enum(GoalCategoryValues).optional().describe("Category (defaults to other)"),
        targetDate: toolDateSchema
          .optional()
          .describe("Target completion date in ISO format (e.g. 2025-06-01)"),
        milestones: z
          .array(
            z.object({
              title: toolTitleSchema.describe("Milestone title"),
            }),
          )
          .max(100)
          .optional()
          .describe("List of milestones for this goal"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { title, description, category, targetDate, milestones } = args as {
        title: string;
        description?: string;
        category?: GoalCategory;
        targetDate?: string;
        milestones?: { title: string }[];
      };

      const goal = await goalService.create({
        title,
        description: description ?? null,
        status: "active",
        category: category || "other",
        targetDate: targetDate ?? null,
        milestones:
          milestones?.map((m, i) => ({
            title: m.title,
            sortOrder: i,
          })) ?? [],
      });

      return JSON.stringify(goal.toJSON(), null, 2);
    }),
  });

  const updateGoal = new FunctionTool({
    name: "update_goal",
    description: "Update an existing goal's properties or milestones",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the goal to update"),
        title: toolTitleSchema.optional().describe("New title"),
        description: toolDescriptionSchema.optional().describe("New description"),
        status: z.enum(GoalStatusValues).optional().describe("New status"),
        category: z.enum(GoalCategoryValues).optional().describe("New category"),
        targetDate: toolDateSchema.optional().describe("New target date in ISO format"),
        milestones: z
          .array(
            z.object({
              id: uuidArgSchema.optional().describe("Existing milestone UUID to preserve"),
              title: toolTitleSchema.describe("Milestone title"),
              completed: z.boolean().optional().describe("Whether milestone is done"),
            }),
          )
          .max(100)
          .optional()
          .describe("Replace milestones with this list"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const { title, description, status, category, targetDate, milestones } = args as {
        title?: string;
        description?: string;
        status?: GoalStatus;
        category?: GoalCategory;
        targetDate?: string;
        milestones?: { id?: string; title: string; completed?: boolean }[];
      };

      const normalizedMilestones = milestones?.map((m, i) => ({
        ...(m.id ? { id: assertValidUuid(m.id, "milestone.id") } : {}),
        title: m.title,
        completed: m.completed ?? false,
        sortOrder: i,
      }));

      const updated = await goalService.update({
        id,
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(status !== undefined && { status }),
        ...(category !== undefined && { category }),
        ...(targetDate !== undefined && { targetDate: targetDate || null }),
        ...(normalizedMilestones !== undefined && { milestones: normalizedMilestones }),
      });
      return JSON.stringify(updated.toJSON(), null, 2);
    }),
  });

  const deleteGoal = new FunctionTool({
    name: "delete_goal",
    description: "Delete a goal and all its milestones by ID",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the goal to delete"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const goal = await goalService.findById(id);
      if (!goal) return `Goal with ID "${id}" not found`;

      await goalService.delete({ id });
      return `Goal "${goal.title}" (${id}) deleted successfully`;
    }),
  });

  const toggleMilestone = new FunctionTool({
    name: "toggle_milestone",
    description: "Toggle a milestone's completion status within a goal",
    parameters: params(
      z.object({
        goalId: uuidArgSchema.describe("The UUID of the goal"),
        milestoneId: uuidArgSchema.describe("The UUID of the milestone to toggle"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const goalId = assertValidUuid(args.goalId, "goalId");
      const milestoneId = assertValidUuid(args.milestoneId, "milestoneId");

      const updated = await goalService.toggleMilestone({ goalId, milestoneId });
      return JSON.stringify(updated.toJSON(), null, 2);
    }),
  });

  return [
    listGoals,
    getGoalById,
    searchGoals,
    getGoalStatistics,
    createGoal,
    updateGoal,
    deleteGoal,
    toggleMilestone,
  ];
}
