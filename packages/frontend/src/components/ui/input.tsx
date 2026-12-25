import * as React from "react";
import { cn } from "../../lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-12 w-full rounded-2xl border border-gray-300/90 bg-surface px-4 py-2 text-base sm:text-[15px] transition-[background-color,border-color,box-shadow]",
          "placeholder:text-ink-faded focus:outline-none focus:ring-2 focus:ring-purple-text/80 focus:border-transparent focus:bg-white focus:shadow-sm text-gray-900",
          "disabled:cursor-not-allowed disabled:opacity-50",
          type === "date" &&
            "[&::-webkit-calendar-picker-indicator]:ml-auto [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60 hover:[&::-webkit-calendar-picker-indicator]:opacity-100",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
