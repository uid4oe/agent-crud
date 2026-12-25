import { ArrowDown, ArrowUp, ChevronDown, X } from "lucide-react";
import type { ReactNode } from "react";
import { defaultSortOrderForField } from "../../lib/url-state";
import { cn } from "../../lib/utils";

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterConfig {
  key: string;
  label: string;
  options: readonly FilterOption[];
}

export interface SortOption {
  value: string;
  label: string;
}

interface FilterSortBarProps {
  filters: FilterConfig[];
  activeFilters: Record<string, string | undefined>;
  onFilterChange: (key: string, value: string | undefined) => void;
  sortOptions?: readonly SortOption[];
  activeSort?: string;
  sortOrder?: "asc" | "desc";
  onSortChange?: (sortBy: string | undefined, sortOrder: "asc" | "desc") => void;
  showClearButton?: boolean;
  hasExtraFilters?: boolean;
  onClearAll?: () => void;
  children?: ReactNode;
}

export function FilterSortBar({
  filters,
  activeFilters,
  onFilterChange,
  sortOptions,
  activeSort,
  sortOrder = "desc",
  onSortChange,
  showClearButton = true,
  hasExtraFilters = false,
  onClearAll,
  children,
}: FilterSortBarProps) {
  const hasActiveFilters = Object.values(activeFilters).some(Boolean) || hasExtraFilters;

  const handleClear = () => {
    if (onClearAll) {
      onClearAll();
      return;
    }
    for (const filter of filters) {
      onFilterChange(filter.key, undefined);
    }
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {filters.map((filter) => (
        <div key={filter.key} className="relative inline-flex items-center">
          <select
            name={`filter-${filter.key}`}
            aria-label={`Filter by ${filter.key}`}
            value={activeFilters[filter.key] ?? ""}
            onChange={(e) => onFilterChange(filter.key, e.target.value || undefined)}
            className={cn(
              "min-h-[44px] [@media(pointer:fine)]:min-h-[36px] text-base md:text-xs px-3 pr-8 md:pr-7 rounded-full border transition-colors duration-150 appearance-none cursor-pointer",
              activeFilters[filter.key]
                ? "border-gray-400 bg-surface text-ink font-medium"
                : "border-gray-300 bg-white text-gray-600 hover:border-gray-400",
            )}
          >
            <option value="">{filter.label}</option>
            {filter.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 h-3 w-3 text-gray-500"
            aria-hidden="true"
          />
        </div>
      ))}

      {sortOptions && onSortChange && (
        <div className="relative inline-flex items-center">
          <select
            name="sort-by"
            aria-label="Sort items"
            value={activeSort ?? ""}
            onChange={(e) => {
              const nextSort = e.target.value || undefined;
              onSortChange(
                nextSort,
                nextSort !== activeSort ? defaultSortOrderForField(nextSort) : sortOrder,
              );
            }}
            className={cn(
              "min-h-[44px] [@media(pointer:fine)]:min-h-[36px] text-base md:text-xs px-3 pr-8 md:pr-7 rounded-full border transition-colors duration-150 appearance-none cursor-pointer",
              activeSort
                ? "border-gray-400 bg-surface text-ink font-medium"
                : "border-gray-300 bg-white text-gray-600 hover:border-gray-400",
            )}
          >
            <option value="">Sort by…</option>
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 h-3 w-3 text-gray-500"
            aria-hidden="true"
          />
        </div>
      )}

      {sortOptions && onSortChange && activeSort && (
        <button
          type="button"
          onClick={() => onSortChange(activeSort, sortOrder === "asc" ? "desc" : "asc")}
          className="min-h-[44px] min-w-[44px] [@media(pointer:fine)]:min-h-[36px] [@media(pointer:fine)]:min-w-[36px] inline-flex items-center justify-center rounded-full border border-gray-300 bg-white text-gray-600 hover:border-gray-400 hover:text-ink transition-colors duration-150"
          title={
            sortOrder === "asc"
              ? "Sorted ascending — click for descending"
              : "Sorted descending — click for ascending"
          }
          aria-label={
            sortOrder === "asc"
              ? "Sorted ascending, switch to descending"
              : "Sorted descending, switch to ascending"
          }
        >
          {sortOrder === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      )}

      {children}

      {showClearButton && hasActiveFilters && (
        <button
          type="button"
          onClick={handleClear}
          className="min-h-[44px] [@media(pointer:fine)]:min-h-[36px] text-base md:text-xs px-3 rounded-full text-ink-faded hover:text-ink hover:bg-gray-100 transition-colors duration-150 inline-flex items-center gap-1"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Clear
        </button>
      )}
    </div>
  );
}
