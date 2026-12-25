import { Check } from "lucide-react";
import { useMemo } from "react";
import { cn } from "../../lib/utils";
import type { Milestone } from "../../types";

interface MilestoneListProps {
  milestones: Milestone[];
  goalTitle?: string;
  onToggle?: (milestoneId: string) => void;
  muted?: boolean;
}

export function MilestoneList({
  milestones,
  goalTitle,
  onToggle,
  muted = false,
}: MilestoneListProps) {
  const sortedMilestones = useMemo(
    () => [...milestones].sort((a, b) => a.sortOrder - b.sortOrder),
    [milestones],
  );

  if (sortedMilestones.length === 0) return null;

  const total = sortedMilestones.length;
  const completed = sortedMilestones.filter((m) => m.completed).length;
  const pct = Math.round((completed / total) * 100);
  const progressLabel = goalTitle ? `${goalTitle} progress` : "Goal progress";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={progressLabel}
          aria-valuetext={`${completed} of ${total} milestones (${pct}%)`}
          className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden"
        >
          <div
            className={cn(
              "h-full w-full origin-left rounded-full transition-transform duration-300 ease-out",
              muted ? "bg-gray-500" : "bg-emerald-600",
            )}
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
        <span className="text-ink-faded font-medium text-xs tabular-nums whitespace-nowrap">
          {completed}/{total} ({pct}%)
        </span>
      </div>
      <ul className="space-y-1">
        {sortedMilestones.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle?.(m.id);
              }}
              disabled={!onToggle}
              aria-pressed={m.completed}
              className={cn(
                "w-full flex items-start gap-2 text-left rounded-lg min-h-[44px] [@media(pointer:fine)]:min-h-[28px] py-2 [@media(pointer:fine)]:py-0.5 px-1 -mx-1 transition-colors",
                onToggle ? "hover:bg-gray-50 cursor-pointer" : "cursor-default",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex-shrink-0 mt-[1px] rounded-md border transition-colors duration-150 h-5 w-5 flex items-center justify-center",
                  m.completed
                    ? muted
                      ? "bg-gray-500 border-gray-500 text-white"
                      : "bg-emerald-600 border-emerald-600 text-white"
                    : "border-gray-500 bg-white",
                )}
              >
                {m.completed && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              </span>
              <span
                className={cn(
                  "text-sm leading-snug flex-1 min-w-0 break-words",
                  m.completed ? "line-through text-ink-faded" : "text-ink",
                )}
              >
                {m.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
