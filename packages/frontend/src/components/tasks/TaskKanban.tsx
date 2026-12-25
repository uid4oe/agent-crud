import { useCallback, useMemo } from "react";
import type { Task, TaskPriority, TaskStatus } from "../../types";
import { KanbanBoard } from "../shared";
import { TaskCard } from "./TaskCard";
import { COLUMNS } from "./task-kanban.data";

interface TaskKanbanProps {
  tasks: Task[];
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onStatusChange?: (taskId: string, nextStatus: TaskStatus) => void;
  onPriorityChange?: (taskId: string, nextPriority: TaskPriority) => void;
  onTagClick?: (tag: string) => void;
  activeTag?: string;
  compact?: boolean;
}

const getTaskStatus = (task: Task) => task.status;
const getTaskId = (task: Task) => task.id;
const getTaskTitle = (task: Task) => task.title;

export function TaskKanban({
  tasks,
  onEdit,
  onDelete,
  onStatusChange,
  onPriorityChange,
  onTagClick,
  activeTag,
  compact = false,
}: TaskKanbanProps) {
  const handleStatusToggle = useMemo(
    () =>
      onStatusChange
        ? (task: Task, nextStatus: TaskStatus) => onStatusChange(task.id, nextStatus)
        : undefined,
    [onStatusChange],
  );

  const handleItemMoved = useMemo(
    () =>
      onStatusChange
        ? (task: Task, _from: TaskStatus, to: TaskStatus) => onStatusChange(task.id, to)
        : undefined,
    [onStatusChange],
  );

  const renderTask = useCallback(
    (task: Task) => (
      <TaskCard
        task={task}
        onEdit={onEdit}
        onDelete={onDelete}
        onStatusToggle={handleStatusToggle}
        onStatusChange={onStatusChange}
        onPriorityChange={onPriorityChange}
        onTagClick={onTagClick}
        activeTag={activeTag}
      />
    ),
    [onEdit, onDelete, handleStatusToggle, onStatusChange, onPriorityChange, onTagClick, activeTag],
  );

  return (
    <KanbanBoard
      items={tasks}
      columns={COLUMNS}
      getColumnKey={getTaskStatus}
      getItemKey={getTaskId}
      getItemLabel={getTaskTitle}
      compact={compact}
      renderItem={renderTask}
      onItemMoved={handleItemMoved}
    />
  );
}
