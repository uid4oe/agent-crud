import { useCallback, useMemo } from "react";
import type { Goal, GoalStatus } from "../../types";
import { KanbanBoard } from "../shared";
import { GoalCard } from "./GoalCard";
import { COLUMNS } from "./goal-kanban.data";

interface GoalKanbanProps {
  goals: Goal[];
  onEdit: (goal: Goal) => void;
  onDelete: (goal: Goal) => void;
  onToggleMilestone: (goalId: string, milestoneId: string) => void;
  onStatusChange?: (goalId: string, nextStatus: GoalStatus) => void;
  compact?: boolean;
}

const getGoalStatus = (goal: Goal) => goal.status;
const getGoalId = (goal: Goal) => goal.id;
const getGoalTitle = (goal: Goal) => goal.title;

export function GoalKanban({
  goals,
  onEdit,
  onDelete,
  onToggleMilestone,
  onStatusChange,
  compact = false,
}: GoalKanbanProps) {
  const handleItemMoved = useMemo(
    () =>
      onStatusChange
        ? (goal: Goal, _from: GoalStatus, to: GoalStatus) => onStatusChange(goal.id, to)
        : undefined,
    [onStatusChange],
  );

  const renderGoal = useCallback(
    (goal: Goal) => (
      <GoalCard
        goal={goal}
        onEdit={onEdit}
        onDelete={onDelete}
        onToggleMilestone={onToggleMilestone}
      />
    ),
    [onEdit, onDelete, onToggleMilestone],
  );

  return (
    <KanbanBoard
      items={goals}
      columns={COLUMNS}
      getColumnKey={getGoalStatus}
      getItemKey={getGoalId}
      getItemLabel={getGoalTitle}
      compact={compact}
      renderItem={renderGoal}
      onItemMoved={handleItemMoved}
    />
  );
}
