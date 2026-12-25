interface FilterBannerProps {
  showing: number;
  total: number;
  label: string;
  onShowAll: () => void;
}

export function FilterBanner({ showing, total, label, onShowAll }: FilterBannerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="flex items-center justify-between mx-4 mt-2 mb-1 px-3.5 py-1.5 bg-surface border border-gray-200/80 rounded-full text-xs"
    >
      <span className="text-ink-secondary tabular-nums">
        Showing <span className="font-semibold text-ink">{showing}</span> of{" "}
        <span className="font-semibold text-ink">{total}</span> {label}
      </span>
      <button
        type="button"
        onClick={onShowAll}
        className="inline-flex items-center text-ink hover:underline font-medium transition-colors duration-150 min-h-[44px] [@media(pointer:fine)]:min-h-0 px-2 py-2 [@media(pointer:fine)]:py-1"
      >
        Show all
      </button>
    </div>
  );
}
