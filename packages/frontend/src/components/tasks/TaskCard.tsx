import { Calendar } from "lucide-react";
import { memo, useCallback } from "react";
import { formatDueDate } from "../../lib/date";
import { cn, timeAgo } from "../../lib/utils";
import type { Task, TaskPriority, TaskStatus } from "../../types";
import { CardActionPill, TagPillList } from "../shared";
import { Badge } from "../ui/badge";
import { NEXT_PRIORITY, PRIORITY_CONFIG, STATUS_CONFIG } from "./task-card.data";
import { prefetchTaskForm } from "./task-dialogs.data";

export interface TaskCardProps {
  task: Task;
  onEdit?: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onStatusToggle?: (task: Task, newStatus: TaskStatus) => void;
  onStatusChange?: (taskId: string, nextStatus: TaskStatus) => void;
  onPriorityChange?: (taskId: string, nextPriority: TaskPriority) => void;
  onTagClick?: (tag: string) => void;
  activeTag?: string;
}

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  pending: "in_progress",
  in_progress: "completed",
  completed: "pending",
};

export const TaskCard = memo(function TaskCard({
  task,
  onEdit,
  onDelete,
  onStatusToggle,
  onStatusChange,
  onPriorityChange,
  onTagClick,
  activeTag,
}: TaskCardProps) {
  const config = STATUS_CONFIG[task.status] ?? STATUS_CONFIG.pending;
  const StatusIcon = config.icon;
  const isCompleted = task.status === "completed";
  const currentPriority: TaskPriority = task.priority ?? "normal";
  const priorityConfig = PRIORITY_CONFIG[currentPriority];
  const PriorityIcon = priorityConfig.icon;
  const nextPriority = NEXT_PRIORITY[currentPriority];
  const nextPriorityLabel = PRIORITY_CONFIG[nextPriority].label;
  const nextStatus = NEXT_STATUS[task.status] ?? "pending";
  const nextStatusLabel = STATUS_CONFIG[nextStatus].label;
  const dueInfo = task.dueDate ? formatDueDate(task.dueDate) : null;

  const handleEdit = useCallback(() => {
    onEdit?.(task);
  }, [onEdit, task]);

  const handleDelete = useCallback(() => {
    onDelete?.(task);
  }, [onDelete, task]);

  const statusIcon = (
    <StatusIcon
      aria-hidden="true"
      className={cn(
        "h-5 w-5 transition-colors duration-150",
        task.status === "completed"
          ? "text-green-600"
          : task.status === "in_progress"
            ? "text-blue-600"
            : "text-gray-500",
        onStatusToggle && "hover:text-green-600",
      )}
    />
  );

  return (
    <div
      className={cn(
        "group relative flex flex-col p-3.5 sm:p-4 rounded-2xl transition-[border-color,box-shadow,transform] duration-200 border min-w-0",
        "border-gray-200 hover:border-gray-300 hover:shadow-[0_4px_12px_rgba(0,0,0,0.05)]",
        isCompleted ? "bg-gray-50/50" : "bg-white",
      )}
    >
      <div className="task-card-header mb-2.5 min-w-0">
        <div className="flex items-center gap-0.5 [@media(pointer:fine)]:gap-1 shrink-0">
          <div className="shrink-0">
            {onStatusToggle ? (
              <button
                type="button"
                data-kanban-column-trigger="toggle"
                onClick={() => onStatusToggle(task, isCompleted ? "pending" : "completed")}
                className="inline-flex items-center justify-center rounded-full h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 -ml-2 [@media(pointer:fine)]:-ml-1 transition-[background-color,transform] duration-150 hover:bg-gray-100 active:scale-90"
                title={`Mark as ${isCompleted ? "pending" : "completed"}`}
                aria-label={`Mark "${task.title}" as ${isCompleted ? "pending" : "completed"}`}
                aria-pressed={isCompleted}
              >
                {statusIcon}
              </button>
            ) : (
              statusIcon
            )}
          </div>
          {onPriorityChange ? (
            <button
              type="button"
              onClick={() => onPriorityChange(task.id, nextPriority)}
              aria-label={`Priority: ${priorityConfig.label} for ${task.title}. Click to set ${nextPriorityLabel}`}
              title={`${priorityConfig.label} priority — click to set ${nextPriorityLabel}`}
              className={cn(
                "inline-flex items-center justify-center rounded-full h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 hover:bg-gray-100 transition-[background-color,opacity,transform] duration-150 active:scale-90 shrink-0",
                currentPriority === "normal" &&
                  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
              )}
            >
              <PriorityIcon
                className={cn("h-3.5 w-3.5", priorityConfig.color)}
                aria-hidden="true"
              />
            </button>
          ) : (
            currentPriority !== "normal" && (
              <PriorityIcon
                role="img"
                className={cn("h-3.5 w-3.5 shrink-0", priorityConfig.color)}
                aria-label={`${priorityConfig.label} priority`}
              />
            )
          )}
        </div>

        <div className="task-card-status min-w-0">
          {onStatusChange ? (
            <button
              type="button"
              data-kanban-column-trigger="badge"
              onClick={() => onStatusChange(task.id, nextStatus)}
              aria-label={`Status: ${config.label} for ${task.title}. Click to move to ${nextStatusLabel}`}
              title={`Move to ${nextStatusLabel}`}
              className="inline-flex items-center rounded-md min-h-[44px] [@media(pointer:fine)]:min-h-[26px] px-3 [@media(pointer:fine)]:px-2 transition-opacity hover:opacity-80 active:scale-95 shrink-0"
            >
              <Badge
                variant={task.status}
                className="text-[10px] uppercase tracking-wider h-5 py-0 leading-none whitespace-nowrap shrink-0"
              >
                {config.label}
              </Badge>
            </button>
          ) : (
            <Badge
              variant={task.status}
              className="text-[10px] uppercase tracking-wider h-5 py-0 leading-none whitespace-nowrap shrink-0"
            >
              {config.label}
            </Badge>
          )}
        </div>

        <CardActionPill
          resourceNoun="task"
          itemTitle={task.title}
          onEdit={onEdit ? handleEdit : undefined}
          onDelete={onDelete ? handleDelete : undefined}
          onEditIntent={onEdit ? prefetchTaskForm : undefined}
        />
      </div>

      <h3
        className={cn(
          "font-semibold leading-snug text-[15px] mb-1 break-words min-w-0",
          isCompleted ? "line-through text-ink-faded" : "text-ink",
        )}
      >
        {task.title}
      </h3>

      {task.description && (
        <p
          className={cn(
            "text-[13px] leading-relaxed line-clamp-2 mb-3 break-words min-w-0",
            isCompleted ? "text-ink-faded" : "text-ink-secondary",
          )}
        >
          {task.description}
        </p>
      )}

      <div className="flex flex-wrap items-end justify-between gap-2 mt-auto pt-2 border-t border-gray-100 min-w-0">
        <div className="flex flex-col gap-0.5 shrink-0">
          {dueInfo?.text && !isCompleted && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[11px] tabular-nums whitespace-nowrap",
                dueInfo.isOverdue
                  ? "text-red-600 font-medium"
                  : dueInfo.isSoon
                    ? "text-amber-700"
                    : "text-gray-500",
              )}
            >
              <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
              {dueInfo.text}
            </span>
          )}
          <span
            className={cn(
              "text-[11px] tabular-nums whitespace-nowrap",
              isCompleted ? "text-ink-faded" : "text-gray-500",
            )}
          >
            {timeAgo(task.updatedAt || task.createdAt)}
          </span>
        </div>

        <TagPillList tags={task.tags ?? []} onTagClick={onTagClick} activeTag={activeTag} />
      </div>
    </div>
  );
});
