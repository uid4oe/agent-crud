import { Target } from "lucide-react";
import { toDateInputValue } from "../../lib/date";
import type { GoalFormSchema } from "../../lib/validation";
import type { Goal } from "../../types";
import { createPrefetchableLazy } from "../shared";

export const GOAL_EMPTY_STATE = {
  icon: Target,
  title: "No goals yet",
  description:
    "Get started by creating your first goal to track your fitness, nutrition, mindfulness, and sleep habits.",
  createLabel: "Create Goal",
} as const;

export function goalToFormData(goal: Goal): Partial<GoalFormSchema> {
  return {
    title: goal.title,
    description: goal.description || "",
    status: goal.status,
    category: goal.category,
    targetDate: toDateInputValue(goal.targetDate),
    milestones: [...goal.milestones]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((m) => ({ id: m.id, title: m.title, completed: m.completed })),
  };
}

export const { Component: LazyGoalForm, prefetch: prefetchGoalForm } = createPrefetchableLazy(
  () => import("./GoalForm"),
  (module) => module.GoalForm,
);
