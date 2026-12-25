import { keepPreviousData } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "../app/providers/ToastProvider";
import { WORKSPACE_LIST_LIMIT } from "../config";
import { trpc } from "../lib/trpc";
import { parseTags } from "../lib/utils";
import type { TaskFormSchema } from "../lib/validation";
import type { Task, TaskPriority, TaskStatus } from "../types";
import {
  createCrudMutationCallbacks,
  createOptimisticRowMutationOptions,
  InFlightCounter,
} from "./optimistic-list";

interface UseTasksOptions {
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export function useTasks(options: UseTasksOptions = {}) {
  const utils = trpc.useUtils();
  const { addToast } = useToast();
  const [pendingQuickUpdates] = useState(() => new InFlightCounter());

  const queryArg = {
    limit: WORKSPACE_LIST_LIMIT,
    ...(options.sortBy
      ? {
          sortBy: options.sortBy as "updatedAt" | "createdAt" | "title" | "priority" | "dueDate",
          ...(options.sortOrder && { sortOrder: options.sortOrder }),
        }
      : {}),
  };

  const {
    data: response,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
  } = trpc.task.list.useQuery(queryArg, { placeholderData: keepPreviousData });

  const tasks: Task[] | undefined = response?.data;
  const loadedCount = tasks?.length ?? 0;
  const totalCount = response?.total ?? loadedCount;

  const invalidateTasks = () => {
    utils.task.list.invalidate();
  };

  const createMutation = trpc.task.create.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateTasks,
      addToast,
      successMessage: "Task created",
      errorAction: "Failed to create task",
    }),
  );

  const updateMutation = trpc.task.update.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateTasks,
      addToast,
      successMessage: "Task updated",
      errorAction: "Failed to update task",
    }),
  );

  const quickUpdateMutation = trpc.task.update.useMutation(
    createOptimisticRowMutationOptions({
      getQueryArg: () => queryArg,
      cache: utils.task.list,
      counter: pendingQuickUpdates,
      getPatchAndRollback: (prevTask, variables) => {
        if (!variables.status && !variables.priority) return null;
        return {
          patch: {
            ...(variables.status ? { status: variables.status } : {}),
            ...(variables.priority ? { priority: variables.priority } : {}),
            updatedAt: new Date().toISOString(),
          },
          rollback: {
            ...(variables.status !== undefined ? { status: prevTask.status } : {}),
            ...(variables.priority !== undefined ? { priority: prevTask.priority } : {}),
            updatedAt: prevTask.updatedAt,
          },
        };
      },
      getErrorAction: (variables) =>
        variables.status ? "Failed to move task" : "Failed to update task priority",
      addToast,
      onIdle: invalidateTasks,
    }),
  );

  const deleteMutation = trpc.task.delete.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateTasks,
      addToast,
      successMessage: "Task deleted",
      errorAction: "Failed to delete task",
    }),
  );

  const createTask = (data: TaskFormSchema) =>
    createMutation.mutateAsync({
      title: data.title,
      description: data.description.trim() ? data.description : null,
      status: data.status,
      priority: data.priority,
      dueDate: data.dueDate || null,
      tags: parseTags(data.tags),
    });

  const updateTask = (id: string, data: TaskFormSchema) =>
    updateMutation.mutateAsync({
      id,
      title: data.title,
      description: data.description.trim() ? data.description : null,
      status: data.status,
      priority: data.priority,
      dueDate: data.dueDate || null,
      tags: parseTags(data.tags),
    });

  const { mutate: mutateQuickUpdate } = quickUpdateMutation;
  const moveTask = useCallback(
    (id: string, status: TaskStatus) => mutateQuickUpdate({ id, status }),
    [mutateQuickUpdate],
  );
  const changePriority = useCallback(
    (id: string, priority: TaskPriority) => mutateQuickUpdate({ id, priority }),
    [mutateQuickUpdate],
  );
  const deleteTask = (id: string) => deleteMutation.mutateAsync({ id });

  return {
    tasks,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
    createTask,
    updateTask,
    moveTask,
    changePriority,
    deleteTask,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
