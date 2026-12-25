import { cn } from "../../lib/utils";

interface TagPillListProps {
  tags: string[];
  onTagClick?: (tag: string) => void;
  activeTag?: string;
  maxVisible?: number;
}

export function TagPillList({ tags, onTagClick, activeTag, maxVisible = 3 }: TagPillListProps) {
  if (!tags || tags.length === 0) return null;

  return (
    <div className="flex items-center gap-2 [@media(pointer:fine)]:gap-1.5 flex-wrap justify-end min-w-0">
      {tags.slice(0, maxVisible).map((tag) => {
        const isActive = activeTag?.toLowerCase() === tag.toLowerCase();
        return onTagClick ? (
          <button
            key={tag}
            type="button"
            onClick={() => onTagClick(tag)}
            aria-pressed={isActive}
            className={cn(
              "font-medium rounded-full text-[11px] min-h-[36px] px-3 [@media(pointer:fine)]:min-h-0 [@media(pointer:fine)]:px-2 [@media(pointer:fine)]:py-0.5 transition-colors max-w-[140px] truncate",
              isActive
                ? "bg-gray-900 text-white"
                : "bg-surface text-gray-600 hover:bg-surface-hover hover:text-ink",
            )}
          >
            {tag}
          </button>
        ) : (
          <span
            key={tag}
            className="font-medium bg-surface text-gray-600 rounded-full text-[11px] px-2.5 py-1 max-w-[140px] truncate"
          >
            {tag}
          </span>
        );
      })}
      {tags.length > maxVisible && (
        <span
          title={tags.slice(maxVisible).join(", ")}
          className="font-medium text-ink-faded tabular-nums text-[11px] px-1 py-1 shrink-0"
        >
          +{tags.length - maxVisible}
        </span>
      )}
    </div>
  );
}
