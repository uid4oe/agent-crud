import { ListTodo } from "lucide-react";
import { toDateInputValue } from "../../lib/date";
import type { TaskFormSchema } from "../../lib/validation";
import type { Task } from "../../types";
import { createPrefetchableLazy } from "../shared";

export const TASK_EMPTY_STATE = {
  icon: ListTodo,
  title: "No tasks yet",
  description: "Get started by creating your first task to keep track of what you need to do.",
  createLabel: "Create Task",
} as const;

export function taskToFormData(task: Task): Partial<TaskFormSchema> {
  return {
    title: task.title,
    description: task.description || "",
    status: task.status,
    priority: task.priority ?? "normal",
    dueDate: toDateInputValue(task.dueDate),
    tags: task.tags?.join(", ") ?? "",
  };
}

export const { Component: LazyTaskForm, prefetch: prefetchTaskForm } = createPrefetchableLazy(
  () => import("./TaskForm"),
  (module) => module.TaskForm,
);
