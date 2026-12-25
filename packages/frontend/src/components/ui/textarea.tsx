import * as React from "react";
import { cn } from "../../lib/utils";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[120px] w-full rounded-3xl border border-gray-300/90 bg-surface px-5 py-4 text-base sm:text-[15px] leading-relaxed transition-[background-color,border-color,box-shadow]",
          "placeholder:text-ink-faded focus:outline-none focus:ring-2 focus:ring-purple-text/80 focus:border-transparent focus:bg-white focus:shadow-sm text-gray-900",
          "disabled:cursor-not-allowed disabled:opacity-50 resize-none",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
