import { cn } from "../../lib/utils";
import MarkdownRenderer from "../chat/MarkdownRenderer";

interface NoteMarkdownPreviewProps {
  content: string;
  className?: string;
}

export function NoteMarkdownPreview({ content, className }: NoteMarkdownPreviewProps) {
  const trimmed = content.trim();
  if (!trimmed) {
    return <p className={cn("text-[13px] text-ink-faded italic", className)}>Empty note</p>;
  }

  return (
    <div className={cn("min-w-0 break-words", className)}>
      <MarkdownRenderer content={trimmed} variant="note" />
    </div>
  );
}
