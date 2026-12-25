import { Search, X } from "lucide-react";
import { useId } from "react";

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function SearchInput({ value, onChange, placeholder = "Search…" }: SearchInputProps) {
  const inputId = useId();

  return (
    <div className="relative flex-1">
      <Search
        className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-faded pointer-events-none"
        aria-hidden="true"
      />
      <input
        id={inputId}
        name="search"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-h-[44px] [@media(pointer:fine)]:min-h-[36px] rounded-full pl-9 pr-11 [@media(pointer:fine)]:pr-9 text-base md:text-sm bg-surface border border-gray-300/90 focus:outline-none focus:bg-white focus:border-gray-300 focus:ring-2 focus:ring-purple-text/80 transition-[background-color,border-color,box-shadow] placeholder:text-ink-faded [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-0 [@media(pointer:fine)]:right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7 rounded-full hover:bg-black/5 text-gray-600 hover:text-gray-800 transition-colors duration-150"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
