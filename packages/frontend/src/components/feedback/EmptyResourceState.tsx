import type { LucideIcon } from "lucide-react";
import { Plus } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

interface EmptyResourceStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  createLabel: string;
  onCreateClick: () => void;
  compact?: boolean;
}

export function EmptyResourceState({
  icon: Icon,
  title,
  description,
  createLabel,
  onCreateClick,
  compact = false,
}: EmptyResourceStateProps) {
  return (
    <div
      className={cn(
        "bg-surface rounded-[2rem] text-center flex flex-col items-center justify-center",
        compact ? "p-8 min-h-[240px]" : "p-12 sm:p-16 min-h-[340px]",
      )}
    >
      <div
        className={cn(
          "rounded-full bg-white flex items-center justify-center shadow-sm",
          compact ? "w-12 h-12 mb-4" : "w-16 h-16 mb-6",
        )}
      >
        <Icon className={cn("text-gray-500", compact ? "h-6 w-6" : "h-8 w-8")} aria-hidden="true" />
      </div>
      <h2
        className={cn("font-medium text-gray-900", compact ? "text-base mb-1.5" : "text-xl mb-2")}
      >
        {title}
      </h2>
      <p
        className={cn(
          "text-ink-faded max-w-sm",
          compact ? "text-sm mb-5" : "text-[15px] mb-8",
          "leading-relaxed",
        )}
      >
        {description}
      </p>
      <Button
        onClick={onCreateClick}
        size={compact ? "sm" : "default"}
        className={cn(
          "rounded-full bg-ink hover:bg-ink-hover text-white shadow-sm transition-[background-color,box-shadow,transform]",
          compact ? "px-5" : "px-6 h-11",
        )}
      >
        <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
        {createLabel}
      </Button>
    </div>
  );
}
