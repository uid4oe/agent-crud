import { TASK_STATUS_LABELS } from "../../config/constants";
import type { TaskStatus } from "../../types";
import type { KanbanColumn } from "../shared";

export const COLUMNS: KanbanColumn<TaskStatus>[] = [
  {
    key: "pending",
    label: TASK_STATUS_LABELS.pending,
    emptyText: "No pending tasks",
    color: "bg-amber-50/50",
  },
  {
    key: "in_progress",
    label: TASK_STATUS_LABELS.in_progress,
    emptyText: "No tasks in progress",
    color: "bg-blue-50/50",
  },
  {
    key: "completed",
    label: TASK_STATUS_LABELS.completed,
    emptyText: "No completed tasks",
    color: "bg-emerald-50/50",
  },
];
