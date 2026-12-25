import { FunctionTool } from "@google/adk";
import { z } from "zod";
import {
  type TaskPriority,
  TaskPriorityValues,
  type TaskService,
  type TaskStatus,
  TaskStatusValues,
  type UpdateTaskProps,
} from "../../../../domain/index.js";
import {
  assertValidUuid,
  assertValidUuidArray,
  params,
  safeExecute,
  type ToolArgs,
  toolBulkIdsSchema,
  toolDateSchema,
  toolDescriptionSchema,
  toolSearchQuerySchema,
  toolTagsSchema,
  toolTitleSchema,
  uuidArgSchema,
} from "./tool-helpers.js";

export function createTaskTools(taskService: TaskService): FunctionTool[] {
  const listTasks = new FunctionTool({
    name: "list_tasks",
    description: "List all tasks in the system, optionally filtered by status or priority",
    parameters: params(
      z.object({
        status: z
          .enum(TaskStatusValues)
          .optional()
          .describe("Optional filter by status: pending, in_progress, or completed"),
        priority: z
          .enum(TaskPriorityValues)
          .optional()
          .describe("Optional filter by priority: low, normal, or high"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { status, priority } = args as {
        status?: TaskStatus;
        priority?: TaskPriority;
      };
      const result = await taskService.list({ status, priority });
      const tasks = result.data;

      if (tasks.length === 0) {
        if (status && priority) {
          return `No tasks found with status "${status}" and priority "${priority}"`;
        }
        if (status) {
          return `No tasks found with status "${status}"`;
        }
        if (priority) {
          return `No tasks found with priority "${priority}"`;
        }
        return "No tasks found in the system";
      }

      return JSON.stringify(
        tasks.map((t) => t.toJSON()),
        null,
        2,
      );
    }),
  });

  const getTaskById = new FunctionTool({
    name: "get_task_by_id",
    description: "Get a specific task by its ID to view full details",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the task to retrieve"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const task = await taskService.findById(id);
      if (!task) {
        return `Task with ID "${id}" not found`;
      }
      return JSON.stringify(task.toJSON(), null, 2);
    }),
  });

  const searchTasks = new FunctionTool({
    name: "search_tasks",
    description: "Search tasks by keyword in title or description",
    parameters: params(
      z.object({
        query: toolSearchQuerySchema.describe("Search term to find in task title or description"),
        status: z
          .enum(TaskStatusValues)
          .optional()
          .describe("Optional filter by status: pending, in_progress, or completed"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { query, status } = args as {
        query: string;
        status?: TaskStatus;
      };
      const tasks = await taskService.search(query, status);

      if (tasks.length === 0) {
        return `No tasks found matching "${query}"${status ? ` with status "${status}"` : ""}`;
      }

      return JSON.stringify(
        tasks.map((t) => t.toJSON()),
        null,
        2,
      );
    }),
  });

  const getTaskStatistics = new FunctionTool({
    name: "get_task_statistics",
    description: "Get statistics about tasks: total count, counts by status, recent activity",
    parameters: params(z.object({})),
    execute: safeExecute(async () => {
      const allTasks = await taskService.listAll();
      const completedCount = allTasks.filter((t) => t.status === "completed").length;

      const stats = {
        total: allTasks.length,
        byStatus: {
          pending: allTasks.filter((t) => t.status === "pending").length,
          in_progress: allTasks.filter((t) => t.status === "in_progress").length,
          completed: completedCount,
        },
        completionRate:
          allTasks.length > 0 ? Math.round((completedCount / allTasks.length) * 100) : 0,
        recentTasks: [...allTasks]
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, 5)
          .map((t) => ({
            title: t.title,
            status: t.status,
            createdAt: t.createdAt,
          })),
      };

      return JSON.stringify(stats, null, 2);
    }),
  });

  const createTask = new FunctionTool({
    name: "create_task",
    description: "Create a new task",
    parameters: params(
      z.object({
        title: toolTitleSchema.describe("The title of the task"),
        description: toolDescriptionSchema.optional().describe("Optional description of the task"),
        status: z
          .enum(TaskStatusValues)
          .optional()
          .describe("Status of the task: pending, in_progress, or completed"),
        priority: z
          .enum(TaskPriorityValues)
          .optional()
          .describe("Priority of the task: low, normal, or high"),
        dueDate: toolDateSchema
          .optional()
          .describe("Due date for the task in ISO 8601 format (e.g. 2024-12-31)"),
        tags: toolTagsSchema.optional().describe("Tags for the task"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const { title, description, status, priority, dueDate, tags } = args as {
        title: string;
        description?: string;
        status?: TaskStatus;
        priority?: TaskPriority;
        dueDate?: string;
        tags?: string[];
      };
      const task = await taskService.create({
        title,
        description,
        status: status || "pending",
        priority: priority || "normal",
        dueDate,
        tags,
      });
      return JSON.stringify(task.toJSON(), null, 2);
    }),
  });

  const updateTask = new FunctionTool({
    name: "update_task",
    description: "Update an existing task",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the task to update"),
        title: toolTitleSchema.optional().describe("New title for the task"),
        description: toolDescriptionSchema.optional().describe("New description for the task"),
        status: z
          .enum(TaskStatusValues)
          .optional()
          .describe("New status: pending, in_progress, or completed"),
        priority: z
          .enum(TaskPriorityValues)
          .optional()
          .describe("New priority: low, normal, or high"),
        dueDate: toolDateSchema
          .optional()
          .describe("New due date in ISO 8601 format, or empty string to clear"),
        tags: toolTagsSchema
          .optional()
          .describe(
            "Complete list of tags (replaces ALL existing tags). To add a tag, include all current tags plus the new one.",
          ),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const { title, description, status, priority, dueDate, tags } = args as {
        title?: string;
        description?: string;
        status?: TaskStatus;
        priority?: TaskPriority;
        dueDate?: string;
        tags?: string[];
      };
      const updated = await taskService.update({
        id,
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(status !== undefined && { status }),
        ...(priority !== undefined && { priority }),
        ...(dueDate !== undefined && { dueDate: dueDate === "" ? null : dueDate }),
        ...(tags !== undefined && { tags }),
      });
      return JSON.stringify(updated.toJSON(), null, 2);
    }),
  });

  const deleteTask = new FunctionTool({
    name: "delete_task",
    description: "Delete a task by ID",
    parameters: params(
      z.object({
        id: uuidArgSchema.describe("The UUID of the task to delete"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const id = assertValidUuid(args.id, "id");
      const task = await taskService.findById(id);
      if (!task) {
        return `Task with ID "${id}" not found`;
      }

      await taskService.delete({ id });
      return `Task "${task.title}" (${id}) deleted successfully`;
    }),
  });

  const bulkUpdateTasks = new FunctionTool({
    name: "bulk_update_tasks",
    description:
      "Update multiple tasks at once. Use this when the user wants to change the status, priority, due date, or tags of several tasks (e.g. 'mark all pending tasks as completed').",
    parameters: params(
      z.object({
        ids: toolBulkIdsSchema.describe("Array of task UUIDs to update"),
        status: z.enum(TaskStatusValues).optional().describe("New status for all tasks"),
        priority: z.enum(TaskPriorityValues).optional().describe("New priority for all tasks"),
        dueDate: toolDateSchema
          .optional()
          .describe("New due date in ISO 8601 format for all tasks, or empty string to clear"),
        tags: toolTagsSchema.optional().describe("New tags for all tasks"),
      }),
    ),
    execute: safeExecute(async (args: ToolArgs) => {
      const ids = assertValidUuidArray(args.ids, "ids");
      const { status, priority, dueDate, tags } = args as {
        status?: TaskStatus;
        priority?: TaskPriority;
        dueDate?: string;
        tags?: string[];
      };

      const updateProps: UpdateTaskProps = {};
      if (status) updateProps.status = status;
      if (priority) updateProps.priority = priority;
      if (dueDate !== undefined) updateProps.dueDate = dueDate === "" ? null : dueDate;
      if (tags !== undefined) updateProps.tags = tags;

      const count = await taskService.bulkUpdate(ids, updateProps);
      return `Successfully updated ${count} of ${ids.length} tasks`;
    }),
  });

  return [
    listTasks,
    getTaskById,
    searchTasks,
    getTaskStatistics,
    createTask,
    updateTask,
    deleteTask,
    bulkUpdateTasks,
  ];
}
