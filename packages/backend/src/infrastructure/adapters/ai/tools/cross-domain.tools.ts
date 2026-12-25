import { FunctionTool } from "@google/adk";
import { z } from "zod";
import {
  type GoalCategory,
  GoalCategoryValues,
  type GoalService,
  type GoalStatus,
  GoalStatusValues,
  type NoteCategory,
  NoteCategoryValues,
  type NoteService,
  type TaskPriority,
  TaskPriorityValues,
  type TaskService,
  type TaskStatus,
  TaskStatusValues,
} from "../../../../domain/index.js";
import {
  params,
  safeExecute,
  type ToolArgs,
  toolDescriptionSchema,
  toolNoteContentSchema,
  toolSearchQuerySchema,
  toolTagsSchema,
  toolTitleSchema,
} from "./tool-helpers.js";

export function createCrossDomainTools(deps: {
  taskService?: TaskService;
  noteService?: NoteService;
  goalService?: GoalService;
}): FunctionTool[] {
  const tools: FunctionTool[] = [];

  if (deps.taskService) {
    const taskService = deps.taskService;

    tools.push(
      new FunctionTool({
        name: "search_other_tasks",
        description:
          "Search tasks from another domain for cross-referencing (read-only). Use this to find related tasks.",
        parameters: params(
          z.object({
            query: toolSearchQuerySchema.describe(
              "Search term to find in task title or description",
            ),
          }),
        ),
        execute: safeExecute(async (args: ToolArgs) => {
          const { query } = args as { query: string };
          const tasks = await taskService.search(query);
          if (tasks.length === 0) return `No tasks found matching "${query}"`;
          return JSON.stringify(
            tasks.slice(0, 5).map((t) => ({
              id: t.id,
              title: t.title,
              status: t.status,
              priority: t.priority,
            })),
            null,
            2,
          );
        }),
      }),
    );

    tools.push(
      new FunctionTool({
        name: "create_other_task",
        description:
          "Create a task from another domain agent. Use this when the user asks you to also create tasks as part of a compound request.",
        parameters: params(
          z.object({
            title: toolTitleSchema.describe("The title of the task"),
            description: toolDescriptionSchema.optional().describe("Optional description"),
            status: z.enum(TaskStatusValues).optional().describe("Status (defaults to pending)"),
            priority: z
              .enum(TaskPriorityValues)
              .optional()
              .describe("Priority (defaults to normal)"),
            tags: toolTagsSchema.optional().describe("Tags for the task"),
          }),
        ),
        execute: safeExecute(async (args: ToolArgs) => {
          const { title, description, status, priority, tags } = args as {
            title: string;
            description?: string;
            status?: TaskStatus;
            priority?: TaskPriority;
            tags?: string[];
          };
          const task = await taskService.create({
            title,
            description,
            status: status || "pending",
            priority: priority || "normal",
            tags,
          });
          return JSON.stringify(task.toJSON(), null, 2);
        }),
      }),
    );
  }

  if (deps.noteService) {
    const noteService = deps.noteService;

    tools.push(
      new FunctionTool({
        name: "search_other_notes",
        description:
          "Search notes from another domain for cross-referencing (read-only). Use this to find related notes.",
        parameters: params(
          z.object({
            query: toolSearchQuerySchema.describe("Search term to find in note title or content"),
          }),
        ),
        execute: safeExecute(async (args: ToolArgs) => {
          const { query } = args as { query: string };
          const notes = await noteService.search(query);
          if (notes.length === 0) return `No notes found matching "${query}"`;
          return JSON.stringify(
            notes.slice(0, 5).map((n) => ({
              id: n.id,
              title: n.title,
              category: n.category,
              tags: n.tags,
            })),
            null,
            2,
          );
        }),
      }),
    );

    tools.push(
      new FunctionTool({
        name: "create_other_note",
        description:
          "Create a note from another domain agent. Use this when the user asks you to also create a note as part of a compound request.",
        parameters: params(
          z.object({
            title: toolTitleSchema.describe("The title of the note"),
            content: toolNoteContentSchema.describe("The content of the note"),
            category: z
              .enum(NoteCategoryValues)
              .optional()
              .describe("Category (defaults to general)"),
            tags: toolTagsSchema.optional().describe("Tags for the note"),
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
            tags,
          });
          return JSON.stringify(note.toJSON(), null, 2);
        }),
      }),
    );
  }

  if (deps.goalService) {
    const goalService = deps.goalService;

    tools.push(
      new FunctionTool({
        name: "search_other_goals",
        description:
          "Search goals from another domain for cross-referencing (read-only). Use this to find related goals.",
        parameters: params(
          z.object({
            query: toolSearchQuerySchema.describe(
              "Search term to find in goal title, description, or milestone titles",
            ),
          }),
        ),
        execute: safeExecute(async (args: ToolArgs) => {
          const { query } = args as { query: string };
          const goals = await goalService.search(query);
          if (goals.length === 0) return `No goals found matching "${query}"`;
          return JSON.stringify(
            goals.slice(0, 5).map((g) => ({
              id: g.id,
              title: g.title,
              status: g.status,
              category: g.category,
            })),
            null,
            2,
          );
        }),
      }),
    );

    tools.push(
      new FunctionTool({
        name: "create_other_goal",
        description:
          "Create a goal from another domain agent. Use this when the user asks you to also create a goal as part of a compound request.",
        parameters: params(
          z.object({
            title: toolTitleSchema.describe("The title of the goal"),
            description: toolDescriptionSchema.optional().describe("Optional description"),
            category: z
              .enum(GoalCategoryValues)
              .optional()
              .describe("Category (defaults to other)"),
            status: z.enum(GoalStatusValues).optional().describe("Status (defaults to active)"),
          }),
        ),
        execute: safeExecute(async (args: ToolArgs) => {
          const { title, description, category, status } = args as {
            title: string;
            description?: string;
            category?: GoalCategory;
            status?: GoalStatus;
          };
          const goal = await goalService.create({
            title,
            description,
            category: category || "other",
            status: status || "active",
          });
          return JSON.stringify(goal.toJSON(), null, 2);
        }),
      }),
    );
  }

  return tools;
}
