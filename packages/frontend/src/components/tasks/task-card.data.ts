import { AlertTriangle, ArrowDown, CheckCircle2, CircleDot, Clock, Minus } from "lucide-react";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS } from "../../config/constants";
import type { TaskPriority, TaskStatus } from "../../types";

export const STATUS_CONFIG: Record<TaskStatus, { label: string; icon: typeof Clock }> = {
  pending: { label: TASK_STATUS_LABELS.pending, icon: Clock },
  in_progress: { label: TASK_STATUS_LABELS.in_progress, icon: CircleDot },
  completed: { label: TASK_STATUS_LABELS.completed, icon: CheckCircle2 },
};

export const PRIORITY_CONFIG: Record<
  TaskPriority,
  { label: string; color: string; icon: typeof AlertTriangle }
> = {
  high: { label: TASK_PRIORITY_LABELS.high, color: "text-red-500", icon: AlertTriangle },
  normal: { label: TASK_PRIORITY_LABELS.normal, color: "text-gray-500", icon: Minus },
  low: { label: TASK_PRIORITY_LABELS.low, color: "text-blue-600", icon: ArrowDown },
};

export const NEXT_PRIORITY: Record<TaskPriority, TaskPriority> = {
  low: "normal",
  normal: "high",
  high: "low",
};
