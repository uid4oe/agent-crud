import { Calendar } from "lucide-react";
import { memo, useCallback } from "react";
import { formatCalendarDate } from "../../lib/date";
import { cn, timeAgo } from "../../lib/utils";
import type { Goal } from "../../types";
import { CardActionPill } from "../shared";
import { CATEGORY_CONFIG } from "./goal-card.data";
import { prefetchGoalForm } from "./goal-dialogs.data";
import { MilestoneList } from "./MilestoneList";

export interface GoalCardProps {
  goal: Goal;
  onEdit?: (goal: Goal) => void;
  onDelete?: (goal: Goal) => void;
  onToggleMilestone?: (goalId: string, milestoneId: string) => void;
}

export const GoalCard = memo(function GoalCard({
  goal,
  onEdit,
  onDelete,
  onToggleMilestone,
}: GoalCardProps) {
  const config = CATEGORY_CONFIG[goal.category] ?? CATEGORY_CONFIG.other;
  const CategoryIcon = config.icon;
  const formattedTargetDate = goal.targetDate ? formatCalendarDate(goal.targetDate) : "";

  const handleEdit = useCallback(() => {
    onEdit?.(goal);
  }, [onEdit, goal]);

  const handleDelete = useCallback(() => {
    onDelete?.(goal);
  }, [onDelete, goal]);

  const handleToggle = useCallback(
    (milestoneId: string) => {
      onToggleMilestone?.(goal.id, milestoneId);
    },
    [goal.id, onToggleMilestone],
  );

  return (
    <div className="group relative flex flex-col p-3.5 sm:p-4 rounded-2xl bg-white border border-gray-200 hover:border-gray-300 hover:shadow-[0_4px_12px_rgba(0,0,0,0.05)] transition-[border-color,box-shadow,transform] duration-200 min-w-0">
      <div className="flex items-start justify-between gap-2 mb-2.5 min-w-0">
        <div className={cn("rounded-xl shrink-0 p-2", config.color)}>
          <CategoryIcon className="h-4 w-4" aria-hidden="true" />
        </div>

        <CardActionPill
          resourceNoun="goal"
          itemTitle={goal.title}
          onEdit={onEdit ? handleEdit : undefined}
          onDelete={onDelete ? handleDelete : undefined}
          onEditIntent={onEdit ? prefetchGoalForm : undefined}
        />
      </div>

      <h3 className="font-semibold text-ink leading-snug text-[15px] mb-1.5 break-words min-w-0">
        {goal.title}
      </h3>

      {goal.description && (
        <p className="leading-relaxed text-ink-secondary whitespace-pre-wrap line-clamp-3 text-[13px] mb-3 break-words min-w-0">
          {goal.description}
        </p>
      )}

      {goal.milestones.length > 0 && (
        <div className="mb-3 min-w-0">
          <MilestoneList
            milestones={goal.milestones}
            goalTitle={goal.title}
            onToggle={onToggleMilestone ? handleToggle : undefined}
            muted={goal.status === "abandoned"}
          />
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1 mt-auto pt-2 border-t border-gray-100 min-w-0">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="font-medium text-gray-500 uppercase tracking-wider text-[11px]">
            {config.label}
          </div>
          <div className="text-[11px] text-gray-500 tabular-nums whitespace-nowrap">
            {timeAgo(goal.updatedAt || goal.createdAt)}
          </div>
        </div>

        {formattedTargetDate && (
          <div className="flex items-center gap-1 text-gray-500 tabular-nums shrink-0 whitespace-nowrap">
            <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="text-[11px]">{formattedTargetDate}</span>
          </div>
        )}
      </div>
    </div>
  );
});
