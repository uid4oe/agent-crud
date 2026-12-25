import { AlertCircle } from "lucide-react";
import { useCallback, useMemo } from "react";
import { EmptyFilterState, EmptyResourceState } from "../components/feedback";
import type { FilterConfig, SortOption } from "../components/shared";
import {
  FilterSortBar,
  ResourcePageHeader,
  ResourcePageLayout,
  SearchInput,
  useResourceModalState,
} from "../components/shared";
import { prefetchTaskForm, TASK_EMPTY_STATE, TaskDialogs, TaskKanban } from "../components/tasks";
import { TASK_PRIORITY_OPTIONS } from "../config";
import {
  useCreateNewShortcut,
  useDocumentTitle,
  useEmptyListFilterReset,
  useResourceUrlState,
  useTagFilter,
  useTasks,
} from "../hooks";
import { formatDueDate } from "../lib/date";
import {
  parseTasksUrlState,
  serializeTasksUrlState,
  type TaskSortField,
  type TasksUrlState,
} from "../lib/url-state";
import { cn } from "../lib/utils";
import type { TaskFormSchema } from "../lib/validation";
import type { Task, TaskPriority } from "../types";

const TASK_SORT_OPTIONS: SortOption[] = [
  { value: "updatedAt", label: "Recently Updated" },
  { value: "createdAt", label: "Recently Created" },
  { value: "title", label: "Title" },
  { value: "priority", label: "Priority" },
  { value: "dueDate", label: "Due Date" },
];

const EMPTY_TASK_FILTERS: Partial<TasksUrlState> = {
  q: "",
  priority: undefined,
  tag: undefined,
  overdue: false,
};

export function TasksPage() {
  useDocumentTitle("Tasks");

  const { state: urlState, updateUrlState } = useResourceUrlState({
    parse: parseTasksUrlState,
    serialize: serializeTasksUrlState,
  });
  const {
    q: search,
    priority: filterPriority,
    tag: selectedTag,
    overdue: overdueOnly,
    sort: sortBy,
    order: sortOrder,
  } = urlState;

  const {
    tasks,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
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
  } = useTasks({ sortBy, sortOrder });

  const modal = useResourceModalState<Task, TaskFormSchema>({
    onCreate: createTask,
    onUpdate: updateTask,
    onDelete: removeTask,
    prefetchForm: prefetchTaskForm,
    prefetchTriggerReady: !isLoading && !error,
  });

  useCreateNewShortcut(modal.openCreate);

  const handleTagChange = useCallback(
    (tag: string | undefined, options?: { replace?: boolean }) => {
      updateUrlState({ tag }, options);
    },
    [updateUrlState],
  );

  const { availableTags, canonicalSelectedTag, handleToggleTag } = useTagFilter({
    items: tasks,
    selectedTag,
    isFetching,
    isPlaceholderData,
    error,
    onTagChange: handleTagChange,
  });

  const taskFilters = useMemo<FilterConfig[]>(() => {
    const filters: FilterConfig[] = [
      {
        key: "priority",
        label: "All Priorities",
        options: TASK_PRIORITY_OPTIONS,
      },
    ];
    if (availableTags.length > 0) {
      filters.push({
        key: "tag",
        label: "All Tags",
        options: availableTags.map((tag) => ({ value: tag, label: `#${tag}` })),
      });
    }
    return filters;
  }, [availableTags]);

  const overdueCount = useMemo(() => {
    if (!tasks) return 0;
    return tasks.filter(
      (t) => t.status !== "completed" && Boolean(t.dueDate) && formatDueDate(t.dueDate!).isOverdue,
    ).length;
  }, [tasks]);

  const trimmedSearch = search.trim();
  const hasActiveFilter = trimmedSearch !== "" || !!filterPriority || overdueOnly || !!selectedTag;

  useEmptyListFilterReset({
    isLoaded: tasks !== undefined,
    loadedCount,
    isFetching,
    isPlaceholderData,
    error,
    hasActiveFilter,
    emptyPatch: EMPTY_TASK_FILTERS,
    updateUrlState,
  });

  const filteredTasks = useMemo(() => {
    if (!tasks) return undefined;
    let result = tasks;

    if (trimmedSearch) {
      const q = trimmedSearch.toLowerCase();
      result = result.filter(
        (task) =>
          task.title.toLowerCase().includes(q) ||
          task.description?.toLowerCase().includes(q) ||
          task.tags?.some((t) => t.toLowerCase().includes(q)),
      );
    }

    if (filterPriority) {
      result = result.filter((task) => task.priority === filterPriority);
    }

    if (overdueOnly) {
      result = result.filter(
        (task) =>
          task.status !== "completed" &&
          Boolean(task.dueDate) &&
          formatDueDate(task.dueDate!).isOverdue,
      );
    }

    if (selectedTag) {
      const target = selectedTag.toLowerCase();
      result = result.filter((task) => task.tags?.some((t) => t.toLowerCase() === target));
    }

    return result;
  }, [tasks, trimmedSearch, filterPriority, overdueOnly, selectedTag]);

  const clearAllFilters = () => {
    updateUrlState(EMPTY_TASK_FILTERS);
  };

  const filteredCount = filteredTasks?.length || 0;

  return (
    <ResourcePageLayout
      isLoading={isLoading}
      error={error}
      resourceName="tasks"
      title="Tasks"
      skeletonColumns={3}
      onRetry={() => {
        void refetch();
      }}
    >
      <ResourcePageHeader
        title="Tasks"
        noun="task"
        totalCount={totalCount}
        loadedCount={loadedCount}
        filteredCount={filteredCount}
        hasActiveFilter={hasActiveFilter}
        createLabel="New Task"
        onCreate={modal.openCreate}
        createButtonRef={modal.createButtonRef}
      />

      {loadedCount > 0 && (
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2.5">
          <div className="flex-1 min-w-0 lg:min-w-[240px] lg:max-w-sm">
            <SearchInput
              value={search}
              onChange={(value) => updateUrlState({ q: value }, { replace: true })}
              placeholder="Search tasks, tags…"
            />
          </div>
          <FilterSortBar
            filters={taskFilters}
            activeFilters={{ priority: filterPriority, tag: canonicalSelectedTag }}
            onFilterChange={(key, value) => {
              if (key === "priority") {
                updateUrlState({ priority: value as TaskPriority | undefined });
              } else if (key === "tag") {
                updateUrlState({ tag: value });
              }
            }}
            sortOptions={TASK_SORT_OPTIONS}
            activeSort={sortBy}
            sortOrder={sortOrder}
            onSortChange={(nextSort, nextOrder) => {
              updateUrlState({
                sort: nextSort as TaskSortField | undefined,
                order: nextOrder,
              });
            }}
            showClearButton
            hasExtraFilters={hasActiveFilter}
            onClearAll={clearAllFilters}
          >
            <button
              type="button"
              onClick={() => updateUrlState({ overdue: !overdueOnly })}
              aria-pressed={overdueOnly}
              className={cn(
                "min-h-[44px] [@media(pointer:fine)]:min-h-[36px] inline-flex items-center gap-1.5 text-base md:text-xs px-3 rounded-full border transition-colors duration-150",
                overdueOnly
                  ? "border-red-300 bg-red-50 text-red-700 font-medium"
                  : "border-gray-300 bg-white text-gray-600 hover:border-gray-400",
              )}
            >
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Overdue</span>
              {overdueCount > 0 && (
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums",
                    overdueOnly ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-600",
                  )}
                >
                  {overdueCount}
                </span>
              )}
            </button>
          </FilterSortBar>
        </div>
      )}

      {!tasks?.length ? (
        <EmptyResourceState {...TASK_EMPTY_STATE} onCreateClick={modal.openCreate} />
      ) : filteredTasks && filteredTasks.length === 0 ? (
        <EmptyFilterState onClear={clearAllFilters} />
      ) : (
        <TaskKanban
          tasks={filteredTasks ?? []}
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onStatusChange={moveTask}
          onPriorityChange={changePriority}
          onTagClick={handleToggleTag}
          activeTag={selectedTag}
        />
      )}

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
    </ResourcePageLayout>
  );
}
