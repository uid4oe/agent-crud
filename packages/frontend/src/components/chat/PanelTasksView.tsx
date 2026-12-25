import { useTasks } from "../../hooks";
import type { TaskFormSchema } from "../../lib/validation";
import type { Task } from "../../types";
import { useResourceModalState } from "../shared";
import { prefetchTaskForm, TASK_EMPTY_STATE, TaskDialogs, TaskKanban } from "../tasks";
import { PanelResourceShell } from "./PanelResourceShell";

export function PanelTasksView() {
  const {
    tasks,
    totalCount,
    isLoading,
    error,
    refetch,
    createTask,
    updateTask,
    moveTask,
    changePriority,
    deleteTask: removeTask,
    isCreating,
    isUpdating,
    isDeleting,
  } = useTasks();

  const modal = useResourceModalState<Task, TaskFormSchema>({
    onCreate: createTask,
    onUpdate: updateTask,
    onDelete: removeTask,
    prefetchForm: prefetchTaskForm,
    prefetchTriggerReady: (!isLoading || Boolean(tasks)) && !error,
  });

  return (
    <PanelResourceShell
      domain="tasks"
      label="tasks"
      items={tasks}
      totalCount={totalCount}
      isLoading={isLoading}
      error={error}
      onRetry={() => {
        void refetch();
      }}
      onCreate={modal.openCreate}
      createButtonRef={modal.createButtonRef}
      emptyIcon={TASK_EMPTY_STATE.icon}
      emptyTitle={TASK_EMPTY_STATE.title}
      emptyDescription={TASK_EMPTY_STATE.description}
      emptyCreateLabel={TASK_EMPTY_STATE.createLabel}
      renderContent={(displayedTasks) => (
        <TaskKanban
          tasks={displayedTasks}
          compact
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onStatusChange={moveTask}
          onPriorityChange={changePriority}
        />
      )}
      dialogs={
        <TaskDialogs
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
