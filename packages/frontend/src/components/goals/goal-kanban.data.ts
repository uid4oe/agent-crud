import { GOAL_STATUS_LABELS } from "../../config/constants";
import type { GoalStatus } from "../../types";
import type { KanbanColumn } from "../shared";

export const COLUMNS: KanbanColumn<GoalStatus>[] = [
  {
    key: "active",
    label: GOAL_STATUS_LABELS.active,
    emptyText: "No active goals",
    color: "bg-blue-50/50",
  },
  {
    key: "completed",
    label: GOAL_STATUS_LABELS.completed,
    emptyText: "No completed goals",
    color: "bg-emerald-50/50",
  },
  {
    key: "abandoned",
    label: GOAL_STATUS_LABELS.abandoned,
    emptyText: "No abandoned goals",
    color: "bg-gray-50",
  },
];
