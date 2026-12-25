import { keepPreviousData } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "../app/providers/ToastProvider";
import { WORKSPACE_LIST_LIMIT } from "../config";
import { trpc } from "../lib/trpc";
import { formatActionError } from "../lib/utils";
import type { GoalFormSchema } from "../lib/validation";
import type { Goal, GoalStatus } from "../types";
import {
  createCrudMutationCallbacks,
  createOptimisticRowMutationOptions,
  InFlightCounter,
  patchListItem,
} from "./optimistic-list";

interface UseGoalsOptions {
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

function flipGoalMilestone(goal: Goal, milestoneId: string): Goal {
  return {
    ...goal,
    milestones: goal.milestones.map((m) =>
      m.id === milestoneId ? { ...m, completed: !m.completed } : m,
    ),
  };
}

export function useGoals(options: UseGoalsOptions = {}) {
  const utils = trpc.useUtils();
  const { addToast } = useToast();
  const [pendingMilestones] = useState(() => new Set<string>());
  const [pendingMoves] = useState(() => new InFlightCounter());

  const queryArg = {
    limit: WORKSPACE_LIST_LIMIT,
    ...(options.sortBy
      ? {
          sortBy: options.sortBy as "updatedAt" | "createdAt" | "title" | "targetDate",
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
  } = trpc.goal.list.useQuery(queryArg, { placeholderData: keepPreviousData });

  const goals: Goal[] | undefined = response?.data;
  const loadedCount = goals?.length ?? 0;
  const totalCount = response?.total ?? loadedCount;

  const invalidateGoals = () => {
    utils.goal.list.invalidate();
  };

  const invalidateIfIdle = () => {
    if (pendingMoves.isIdle && pendingMilestones.size === 0) {
      invalidateGoals();
    }
  };

  const createMutation = trpc.goal.create.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateGoals,
      addToast,
      successMessage: "Goal created",
      errorAction: "Failed to create goal",
    }),
  );

  const updateMutation = trpc.goal.update.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateGoals,
      addToast,
      successMessage: "Goal updated",
      errorAction: "Failed to update goal",
    }),
  );

  const moveMutation = trpc.goal.update.useMutation(
    createOptimisticRowMutationOptions({
      getQueryArg: () => queryArg,
      cache: utils.goal.list,
      counter: pendingMoves,
      getPatchAndRollback: (prevGoal, variables) => {
        if (!variables.status) return null;
        return {
          patch: {
            status: variables.status,
            updatedAt: new Date().toISOString(),
          },
          rollback: {
            status: prevGoal.status,
            updatedAt: prevGoal.updatedAt,
          },
        };
      },
      getErrorAction: () => "Failed to move goal",
      addToast,
      onIdle: invalidateIfIdle,
    }),
  );

  const deleteMutation = trpc.goal.delete.useMutation(
    createCrudMutationCallbacks({
      invalidate: invalidateGoals,
      addToast,
      successMessage: "Goal deleted",
      errorAction: "Failed to delete goal",
    }),
  );

  const toggleMilestoneMutation = trpc.goal.toggleMilestone.useMutation({
    onMutate: async ({ goalId, milestoneId }) => {
      const capturedQueryArg = queryArg;
      await utils.goal.list.cancel(capturedQueryArg);
      const current = utils.goal.list.getData(capturedQueryArg);
      if (current) {
        utils.goal.list.setData(
          capturedQueryArg,
          patchListItem(current, goalId, (goal) => flipGoalMilestone(goal, milestoneId)),
        );
      }
      return { capturedQueryArg, didOptimisticallyToggle: Boolean(current) };
    },
    onError: (err, { goalId, milestoneId }, context) => {
      if (context?.didOptimisticallyToggle) {
        const current = utils.goal.list.getData(context.capturedQueryArg);
        if (current) {
          utils.goal.list.setData(
            context.capturedQueryArg,
            patchListItem(current, goalId, (goal) => flipGoalMilestone(goal, milestoneId)),
          );
        }
      }
      addToast(formatActionError(err, "Failed to update milestone"), "error");
    },
    onSettled: (_data, _error, { goalId, milestoneId }) => {
      pendingMilestones.delete(`${goalId}:${milestoneId}`);
      invalidateIfIdle();
    },
  });

  const createGoal = (data: GoalFormSchema) =>
    createMutation.mutateAsync({
      title: data.title,
      description: data.description.trim() ? data.description : null,
      status: data.status,
      category: data.category,
      targetDate: data.targetDate || null,
      milestones: data.milestones,
    });

  const updateGoal = (id: string, data: GoalFormSchema) =>
    updateMutation.mutateAsync({
      id,
      title: data.title,
      description: data.description.trim() ? data.description : null,
      status: data.status,
      category: data.category,
      targetDate: data.targetDate || null,
      milestones: data.milestones,
    });

  const { mutate: mutateMove } = moveMutation;
  const moveGoal = useCallback(
    (id: string, status: GoalStatus) => mutateMove({ id, status }),
    [mutateMove],
  );
  const deleteGoal = (id: string) => deleteMutation.mutateAsync({ id });

  const { mutate: mutateToggleMilestone } = toggleMilestoneMutation;
  const toggleMilestone = useCallback(
    (goalId: string, milestoneId: string) => {
      const key = `${goalId}:${milestoneId}`;
      if (pendingMilestones.has(key)) return;
      pendingMilestones.add(key);
      mutateToggleMilestone({ goalId, milestoneId });
    },
    [mutateToggleMilestone, pendingMilestones],
  );

  return {
    goals,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
    createGoal,
    updateGoal,
    moveGoal,
    deleteGoal,
    toggleMilestone,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
