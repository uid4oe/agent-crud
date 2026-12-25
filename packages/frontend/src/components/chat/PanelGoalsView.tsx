import { useGoals } from "../../hooks";
import type { GoalFormSchema } from "../../lib/validation";
import type { Goal } from "../../types";
import { GOAL_EMPTY_STATE, GoalDialogs, GoalKanban, prefetchGoalForm } from "../goals";
import { useResourceModalState } from "../shared";
import { PanelResourceShell } from "./PanelResourceShell";

export function PanelGoalsView() {
  const {
    goals,
    totalCount,
    isLoading,
    error,
    refetch,
    createGoal,
    updateGoal,
    moveGoal,
    deleteGoal: removeGoal,
    toggleMilestone,
    isCreating,
    isUpdating,
    isDeleting,
  } = useGoals();

  const modal = useResourceModalState<Goal, GoalFormSchema>({
    onCreate: createGoal,
    onUpdate: updateGoal,
    onDelete: removeGoal,
    prefetchForm: prefetchGoalForm,
    prefetchTriggerReady: (!isLoading || Boolean(goals)) && !error,
  });

  return (
    <PanelResourceShell
      domain="goals"
      label="goals"
      items={goals}
      totalCount={totalCount}
      isLoading={isLoading}
      error={error}
      onRetry={() => {
        void refetch();
      }}
      onCreate={modal.openCreate}
      createButtonRef={modal.createButtonRef}
      emptyIcon={GOAL_EMPTY_STATE.icon}
      emptyTitle={GOAL_EMPTY_STATE.title}
      emptyDescription={GOAL_EMPTY_STATE.description}
      emptyCreateLabel={GOAL_EMPTY_STATE.createLabel}
      renderContent={(displayedGoals) => (
        <GoalKanban
          goals={displayedGoals}
          compact
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onToggleMilestone={toggleMilestone}
          onStatusChange={moveGoal}
        />
      )}
      dialogs={
        <GoalDialogs
          createOpen={modal.createOpen}
          onCreateOpenChange={modal.setCreateOpen}
          onCreate={modal.handleCreate}
          isCreating={isCreating}
          editItem={modal.editItem}
          onCloseEdit={modal.closeEdit}
          onUpdate={modal.handleUpdate}
          isUpdating={isUpdating}
          deleteItem={modal.deleteItem}
          onCloseDelete={modal.closeDelete}
          onDelete={modal.handleDelete}
          isDeleting={isDeleting}
          fallbackFocus={modal.fallbackFocus}
        />
      }
    />
  );
}
