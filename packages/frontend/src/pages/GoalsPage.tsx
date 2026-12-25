import { useMemo } from "react";
import { EmptyFilterState, EmptyResourceState } from "../components/feedback";
import { GOAL_EMPTY_STATE, GoalDialogs, GoalKanban, prefetchGoalForm } from "../components/goals";
import type { FilterConfig, SortOption } from "../components/shared";
import {
  FilterSortBar,
  ResourcePageHeader,
  ResourcePageLayout,
  SearchInput,
  useResourceModalState,
} from "../components/shared";
import { GOAL_CATEGORY_OPTIONS } from "../config";
import {
  useCreateNewShortcut,
  useDocumentTitle,
  useEmptyListFilterReset,
  useGoals,
  useResourceUrlState,
} from "../hooks";
import {
  type GoalSortField,
  type GoalsUrlState,
  parseGoalsUrlState,
  serializeGoalsUrlState,
} from "../lib/url-state";
import type { GoalFormSchema } from "../lib/validation";
import type { Goal, GoalCategory } from "../types";

const GOAL_FILTERS: FilterConfig[] = [
  {
    key: "category",
    label: "All Categories",
    options: GOAL_CATEGORY_OPTIONS,
  },
];

const GOAL_SORT_OPTIONS: SortOption[] = [
  { value: "updatedAt", label: "Recently Updated" },
  { value: "createdAt", label: "Recently Created" },
  { value: "title", label: "Title" },
  { value: "targetDate", label: "Target Date" },
];

const EMPTY_GOAL_FILTERS: Partial<GoalsUrlState> = {
  q: "",
  category: undefined,
};

export function GoalsPage() {
  useDocumentTitle("Goals");

  const { state: urlState, updateUrlState } = useResourceUrlState({
    parse: parseGoalsUrlState,
    serialize: serializeGoalsUrlState,
  });
  const { q: search, category: filterCategory, sort: sortBy, order: sortOrder } = urlState;

  const {
    goals,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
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
  } = useGoals({ sortBy, sortOrder });

  const modal = useResourceModalState<Goal, GoalFormSchema>({
    onCreate: createGoal,
    onUpdate: updateGoal,
    onDelete: removeGoal,
    prefetchForm: prefetchGoalForm,
    prefetchTriggerReady: !isLoading && !error,
  });

  useCreateNewShortcut(modal.openCreate);

  const trimmedSearch = search.trim();
  const hasActiveFilter = trimmedSearch !== "" || !!filterCategory;

  useEmptyListFilterReset({
    isLoaded: goals !== undefined,
    loadedCount,
    isFetching,
    isPlaceholderData,
    error,
    hasActiveFilter,
    emptyPatch: EMPTY_GOAL_FILTERS,
    updateUrlState,
  });

  const filteredGoals = useMemo(() => {
    if (!goals) return undefined;
    let result = goals;

    if (trimmedSearch) {
      const query = trimmedSearch.toLowerCase();
      result = result.filter(
        (g) =>
          g.title.toLowerCase().includes(query) ||
          g.description?.toLowerCase().includes(query) ||
          g.milestones.some((m) => m.title.toLowerCase().includes(query)),
      );
    }

    if (filterCategory) {
      result = result.filter((g) => g.category === filterCategory);
    }

    return result;
  }, [goals, trimmedSearch, filterCategory]);

  const clearAllFilters = () => {
    updateUrlState(EMPTY_GOAL_FILTERS);
  };

  const filteredCount = filteredGoals?.length || 0;

  return (
    <ResourcePageLayout
      isLoading={isLoading}
      error={error}
      resourceName="goals"
      title="Goals"
      skeletonColumns={3}
      onRetry={() => {
        void refetch();
      }}
    >
      <ResourcePageHeader
        title="Goals"
        noun="goal"
        totalCount={totalCount}
        loadedCount={loadedCount}
        filteredCount={filteredCount}
        hasActiveFilter={hasActiveFilter}
        createLabel="New Goal"
        onCreate={modal.openCreate}
        createButtonRef={modal.createButtonRef}
      />

      {loadedCount > 0 && (
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2.5">
          <div className="flex-1 min-w-0 lg:min-w-[240px] lg:max-w-sm">
            <SearchInput
              value={search}
              onChange={(value) => updateUrlState({ q: value }, { replace: true })}
              placeholder="Search goals, milestones…"
            />
          </div>
          <FilterSortBar
            filters={GOAL_FILTERS}
            activeFilters={{ category: filterCategory }}
            onFilterChange={(key, value) => {
              if (key === "category") {
                updateUrlState({ category: value as GoalCategory | undefined });
              }
            }}
            sortOptions={GOAL_SORT_OPTIONS}
            activeSort={sortBy}
            sortOrder={sortOrder}
            onSortChange={(nextSort, nextOrder) => {
              updateUrlState({
                sort: nextSort as GoalSortField | undefined,
                order: nextOrder,
              });
            }}
            showClearButton
            hasExtraFilters={hasActiveFilter}
            onClearAll={clearAllFilters}
          />
        </div>
      )}

      {!goals?.length ? (
        <EmptyResourceState {...GOAL_EMPTY_STATE} onCreateClick={modal.openCreate} />
      ) : filteredGoals && filteredGoals.length === 0 ? (
        <EmptyFilterState onClear={clearAllFilters} />
      ) : (
        <GoalKanban
          goals={filteredGoals ?? []}
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onToggleMilestone={toggleMilestone}
          onStatusChange={moveGoal}
        />
      )}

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
    </ResourcePageLayout>
  );
}
