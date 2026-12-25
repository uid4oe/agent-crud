import { useCallback, useMemo } from "react";
import { EmptyFilterState, EmptyResourceState } from "../components/feedback";
import { NOTE_EMPTY_STATE, NoteDialogs, NoteKanban, prefetchNoteForm } from "../components/notes";
import type { FilterConfig, SortOption } from "../components/shared";
import {
  FilterSortBar,
  ResourcePageHeader,
  ResourcePageLayout,
  SearchInput,
  useResourceModalState,
} from "../components/shared";
import { NOTE_CATEGORY_OPTIONS } from "../config";
import {
  useCreateNewShortcut,
  useDocumentTitle,
  useEmptyListFilterReset,
  useNotes,
  useResourceUrlState,
  useTagFilter,
} from "../hooks";
import {
  type NoteSortField,
  type NotesUrlState,
  parseNotesUrlState,
  serializeNotesUrlState,
} from "../lib/url-state";
import type { NoteFormSchema } from "../lib/validation";
import type { Note, NoteCategory } from "../types";

const NOTE_SORT_OPTIONS: SortOption[] = [
  { value: "updatedAt", label: "Recently Updated" },
  { value: "createdAt", label: "Recently Created" },
  { value: "title", label: "Title" },
];

const EMPTY_NOTE_FILTERS: Partial<NotesUrlState> = {
  q: "",
  category: undefined,
  tag: undefined,
};

export function NotesPage() {
  useDocumentTitle("Notes");

  const { state: urlState, updateUrlState } = useResourceUrlState({
    parse: parseNotesUrlState,
    serialize: serializeNotesUrlState,
  });
  const {
    q: search,
    category: filterCategory,
    tag: selectedTag,
    sort: sortBy,
    order: sortOrder,
  } = urlState;

  const {
    notes,
    loadedCount,
    totalCount,
    isLoading,
    isFetching,
    isPlaceholderData,
    error,
    refetch,
    createNote,
    updateNote,
    moveNote,
    deleteNote: removeNote,
    isCreating,
    isUpdating,
    isDeleting,
  } = useNotes({ sortBy, sortOrder });

  const modal = useResourceModalState<Note, NoteFormSchema>({
    onCreate: createNote,
    onUpdate: updateNote,
    onDelete: removeNote,
    prefetchForm: prefetchNoteForm,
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
    items: notes,
    selectedTag,
    isFetching,
    isPlaceholderData,
    error,
    onTagChange: handleTagChange,
  });

  const noteFilters = useMemo<FilterConfig[]>(() => {
    const filters: FilterConfig[] = [
      {
        key: "category",
        label: "All Categories",
        options: NOTE_CATEGORY_OPTIONS,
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

  const trimmedSearch = search.trim();
  const hasActiveFilter = trimmedSearch !== "" || !!filterCategory || !!selectedTag;

  useEmptyListFilterReset({
    isLoaded: notes !== undefined,
    loadedCount,
    isFetching,
    isPlaceholderData,
    error,
    hasActiveFilter,
    emptyPatch: EMPTY_NOTE_FILTERS,
    updateUrlState,
  });

  const filteredNotes = useMemo(() => {
    if (!notes) return undefined;
    let result = notes;

    if (trimmedSearch) {
      const query = trimmedSearch.toLowerCase();
      result = result.filter(
        (note) =>
          note.title.toLowerCase().includes(query) ||
          note.content.toLowerCase().includes(query) ||
          note.tags.some((tag) => tag.toLowerCase().includes(query)),
      );
    }

    if (filterCategory) {
      result = result.filter((note) => note.category === filterCategory);
    }

    if (selectedTag) {
      const target = selectedTag.toLowerCase();
      result = result.filter((note) => note.tags.some((t) => t.toLowerCase() === target));
    }

    return result;
  }, [notes, trimmedSearch, filterCategory, selectedTag]);

  const clearAllFilters = () => {
    updateUrlState(EMPTY_NOTE_FILTERS);
  };

  const filteredCount = filteredNotes?.length || 0;

  return (
    <ResourcePageLayout
      isLoading={isLoading}
      error={error}
      resourceName="notes"
      title="Notes"
      skeletonLayout="rows"
      onRetry={() => {
        void refetch();
      }}
    >
      <ResourcePageHeader
        title="Notes"
        noun="note"
        totalCount={totalCount}
        loadedCount={loadedCount}
        filteredCount={filteredCount}
        hasActiveFilter={hasActiveFilter}
        createLabel="New Note"
        onCreate={modal.openCreate}
        createButtonRef={modal.createButtonRef}
      />

      {loadedCount > 0 && (
        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2.5">
          <div className="flex-1 min-w-0 lg:min-w-[240px] lg:max-w-sm">
            <SearchInput
              value={search}
              onChange={(value) => updateUrlState({ q: value }, { replace: true })}
              placeholder="Search notes, tags…"
            />
          </div>
          <FilterSortBar
            filters={noteFilters}
            activeFilters={{ category: filterCategory, tag: canonicalSelectedTag }}
            onFilterChange={(key, value) => {
              if (key === "category") {
                updateUrlState({ category: value as NoteCategory | undefined });
              } else if (key === "tag") {
                updateUrlState({ tag: value });
              }
            }}
            sortOptions={NOTE_SORT_OPTIONS}
            activeSort={sortBy}
            sortOrder={sortOrder}
            onSortChange={(nextSort, nextOrder) => {
              updateUrlState({
                sort: nextSort as NoteSortField | undefined,
                order: nextOrder,
              });
            }}
            showClearButton
            hasExtraFilters={hasActiveFilter}
            onClearAll={clearAllFilters}
          />
        </div>
      )}

      {!notes?.length ? (
        <EmptyResourceState {...NOTE_EMPTY_STATE} onCreateClick={modal.openCreate} />
      ) : filteredNotes && filteredNotes.length === 0 ? (
        <EmptyFilterState onClear={clearAllFilters} />
      ) : (
        <NoteKanban
          notes={filteredNotes ?? []}
          onEdit={modal.setEditItem}
          onDelete={modal.setDeleteItem}
          onCategoryChange={moveNote}
          onTagClick={handleToggleTag}
          activeTag={selectedTag}
        />
      )}

      <NoteDialogs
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
