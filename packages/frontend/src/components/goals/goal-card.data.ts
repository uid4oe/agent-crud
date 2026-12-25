import { Apple, Brain, Compass, Dumbbell, Moon } from "lucide-react";
import { GOAL_CATEGORY_LABELS } from "../../config/constants";
import type { GoalCategory } from "../../types";

export const CATEGORY_CONFIG: Record<
  GoalCategory,
  { label: string; icon: typeof Dumbbell; color: string }
> = {
  fitness: {
    label: GOAL_CATEGORY_LABELS.fitness,
    icon: Dumbbell,
    color: "bg-orange-50 text-orange-700",
  },
  nutrition: {
    label: GOAL_CATEGORY_LABELS.nutrition,
    icon: Apple,
    color: "bg-green-50 text-green-700",
  },
  mindfulness: {
    label: GOAL_CATEGORY_LABELS.mindfulness,
    icon: Brain,
    color: "bg-purple-50 text-purple-700",
  },
  sleep: {
    label: GOAL_CATEGORY_LABELS.sleep,
    icon: Moon,
    color: "bg-indigo-50 text-indigo-700",
  },
  other: {
    label: GOAL_CATEGORY_LABELS.other,
    icon: Compass,
    color: "bg-gray-100 text-gray-700",
  },
};
