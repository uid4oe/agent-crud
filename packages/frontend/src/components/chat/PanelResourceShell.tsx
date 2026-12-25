import { type LucideIcon, Plus } from "lucide-react";
import { type ReactNode, type RefObject, useMemo } from "react";
import { EmptyResourceState, PageError } from "../feedback";
import { type PanelDomain, useEntityPanel } from "./EntityPanelContext";
import { FilterBanner } from "./FilterBanner";

interface PanelResourceShellProps<T extends { id: string }> {
  domain: PanelDomain;
  label: string;
  items: T[] | undefined;
  totalCount?: number;
  isLoading: boolean;
  error: { message: string } | null;
  onRetry: () => void;
  onCreate: () => void;
  createButtonRef?: RefObject<HTMLButtonElement | null>;
  emptyIcon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
  emptyCreateLabel: string;
  renderContent: (displayedItems: T[]) => ReactNode;
  dialogs: ReactNode;
}

export function PanelResourceShell<T extends { id: string }>({
  domain,
  label,
  items,
  totalCount,
  isLoading,
  error,
  onRetry,
  onCreate,
  createButtonRef,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyCreateLabel,
  renderContent,
  dialogs,
}: PanelResourceShellProps<T>) {
  const { filteredEntityIds, clearFilter } = useEntityPanel();
  const filteredIds = filteredEntityIds?.[domain];

  const { displayedItems, isFiltered } = useMemo(() => {
    if (!items) return { displayedItems: [] as T[], isFiltered: false };
    if (!filteredIds || filteredIds.length === 0) {
      return { displayedItems: items, isFiltered: false };
    }
    const idSet = new Set(filteredIds);
    const matching = items.filter((item) => idSet.has(item.id));
    if (matching.length > 0 && matching.length < items.length) {
      return { displayedItems: matching, isFiltered: true };
    }
    return { displayedItems: items, isFiltered: false };
  }, [items, filteredIds]);

  if (isLoading && !items) {
    return (
      <div className="p-4 space-y-3" role="status" aria-label={`Loading ${label}`}>
        <span className="sr-only">Loading {label}…</span>
        <div className="h-4 w-24 rounded bg-surface animate-pulse" />
        <div className="h-24 rounded-2xl bg-surface/70 animate-pulse" />
        <div className="h-24 rounded-2xl bg-surface/50 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return <PageError resourceName={label} message={error.message} onRetry={onRetry} />;
  }

  const count = totalCount ?? items?.length ?? 0;
  const singular = label.endsWith("s") ? label.slice(0, -1) : label;
  const displayLabel = count === 1 ? singular : label;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 pb-2.5 pt-1 border-b border-gray-100">
        <span className="text-sm text-gray-500 tabular-nums">
          {count} {displayLabel}
        </span>
        <button
          ref={createButtonRef}
          type="button"
          onClick={onCreate}
          aria-label={`New ${singular}`}
          className="flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-0 text-sm font-medium text-purple-foreground bg-purple hover:bg-purple-hover rounded-full transition-[background-color,transform] duration-200 active:scale-[0.97]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New
        </button>
      </div>

      {isFiltered && items && (
        <FilterBanner
          showing={displayedItems.length}
          total={count}
          label={label}
          onShowAll={clearFilter}
        />
      )}

      <div
        data-panel-scroll="true"
        className="flex-1 overflow-y-auto px-3 pt-2.5 pb-6 [[data-demo-active=true]_&]:pb-36"
      >
        {displayedItems.length > 0 ? (
          renderContent(displayedItems)
        ) : (
          <div className="px-1">
            <EmptyResourceState
              icon={emptyIcon}
              title={emptyTitle}
              description={emptyDescription}
              createLabel={emptyCreateLabel}
              onCreateClick={onCreate}
              compact
            />
          </div>
        )}
      </div>

      {dialogs}
    </div>
  );
}
