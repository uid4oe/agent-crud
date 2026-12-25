import { Plus } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "../ui/button";

interface ResourcePageHeaderProps {
  title: string;
  noun: string;
  totalCount: number;
  loadedCount?: number;
  filteredCount: number;
  hasActiveFilter: boolean;
  createLabel: string;
  onCreate: () => void;
  createButtonRef?: RefObject<HTMLButtonElement | null>;
}

export function ResourcePageHeader({
  title,
  noun,
  totalCount,
  loadedCount,
  filteredCount,
  hasActiveFilter,
  createLabel,
  onCreate,
  createButtonRef,
}: ResourcePageHeaderProps) {
  const plural = totalCount === 1 ? noun : `${noun}s`;
  const isTruncated = loadedCount !== undefined && loadedCount < totalCount;
  const subtitle =
    totalCount === 0
      ? `No ${noun}s`
      : hasActiveFilter
        ? isTruncated
          ? `${filteredCount} of ${loadedCount} loaded ${plural} (${totalCount} total)`
          : `${filteredCount} of ${totalCount} ${plural}`
        : isTruncated
          ? `Showing ${loadedCount} of ${totalCount} ${plural}`
          : `${totalCount} ${plural}`;

  return (
    <div className="flex items-center justify-between gap-3 pb-2">
      <div>
        <h1 className="text-[28px] font-medium text-gray-900 tracking-tight leading-tight">
          {title}
        </h1>
        <p
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="text-[15px] text-ink-faded mt-1 tabular-nums"
        >
          {subtitle}
        </p>
      </div>
      <Button
        ref={createButtonRef}
        type="button"
        onClick={onCreate}
        className="shrink-0 rounded-full px-5 h-11 bg-ink hover:bg-ink-hover text-white shadow-sm transition-[background-color,box-shadow,transform]"
      >
        <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
        {createLabel}
      </Button>
    </div>
  );
}
