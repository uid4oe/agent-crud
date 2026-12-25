import { useMemo } from "react";
import { formatNoteExcerpt } from "../../lib/markdown";
import { cn } from "../../lib/utils";

interface NoteExcerptProps {
  content: string;
  className?: string;
}

export function NoteExcerpt({ content, className }: NoteExcerptProps) {
  const excerpt = useMemo(() => {
    const trimmed = content.trim();
    return trimmed ? formatNoteExcerpt(trimmed) : "";
  }, [content]);

  if (!excerpt) {
    return <p className={cn("text-[13px] text-ink-faded italic", className)}>Empty note</p>;
  }

  return (
    <p
      className={cn(
        "text-[13px] leading-relaxed text-ink-secondary whitespace-pre-line line-clamp-4 break-words min-w-0",
        className,
      )}
    >
      {excerpt}
    </p>
  );
}
