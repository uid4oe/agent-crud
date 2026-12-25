import { cn } from "../../lib/utils";

interface AgentIconProps {
  className?: string;
  pulse?: boolean;
}

export function AgentIcon({ className, pulse }: AgentIconProps) {
  return (
    <div
      className={cn(
        "h-6 w-6 flex items-center justify-center text-gray-600",
        pulse && "animate-pulse",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
        <circle cx="12" cy="10" r="3" stroke="currentColor" strokeWidth="1.8" fill="none" />
        <circle cx="6" cy="19" r="2" stroke="currentColor" strokeWidth="1.8" fill="none" />
        <circle cx="18" cy="19" r="2" stroke="currentColor" strokeWidth="1.8" fill="none" />
        <line
          x1="12"
          y1="7"
          x2="12"
          y2="3.8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="12" cy="2.8" r="1.4" fill="currentColor" />
        <line
          x1="10.34"
          y1="12.50"
          x2="7.11"
          y2="17.34"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <line
          x1="13.66"
          y1="12.50"
          x2="16.89"
          y2="17.34"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
