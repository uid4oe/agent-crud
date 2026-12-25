import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { type FocusEvent, useRef } from "react";
import { cn } from "../../lib/utils";

export type ToastType = "success" | "error" | "info";

export interface ToastProps {
  id: string;
  message: string;
  type: ToastType;
  onDismiss: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
}

const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
} as const;

const TOAST_STYLES = {
  success: "bg-green-50 text-green-800 border-green-200",
  error: "bg-red-50 text-red-800 border-red-200",
  info: "bg-blue-50 text-blue-800 border-blue-200",
} as const;

const ICON_STYLES = {
  success: "text-green-600",
  error: "text-red-500",
  info: "text-blue-500",
} as const;

export function Toast({ id, message, type, onDismiss, onPause, onResume }: ToastProps) {
  const Icon = TOAST_ICONS[type];
  const isHoveredRef = useRef(false);
  const isFocusedRef = useRef(false);

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    onPause?.(id);
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    if (!isFocusedRef.current) {
      onResume?.(id);
    }
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    onPause?.(id);
  };

  const handleBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
      return;
    }
    isFocusedRef.current = false;
    if (!isHoveredRef.current) {
      onResume?.(id);
    }
  };

  return (
    <div
      className={cn(
        "flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-lg",
        "animate-in slide-in-from-right-full duration-200",
        TOAST_STYLES[type],
      )}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <Icon className={cn("h-5 w-5 flex-shrink-0", ICON_STYLES[type])} aria-hidden="true" />
      <p className="text-sm font-medium flex-1">{message}</p>
      <button
        type="button"
        onClick={() => onDismiss(id)}
        className="flex-shrink-0 h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 -mr-2 [@media(pointer:fine)]:mr-0 inline-flex items-center justify-center rounded hover:bg-black/5 transition-colors duration-150"
        aria-label={`Dismiss notification: ${message}`}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
