import { ArrowUp, Loader2, Square } from "lucide-react";
import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { isCoarsePointer } from "../../lib/dom";
import { hasOpenModalOverlay } from "../../lib/overlay";
import { cn } from "../../lib/utils";

export const MAX_CHAT_MESSAGE_LENGTH = 20000;
const CHAR_COUNT_WARNING_THRESHOLD = 18000;

export interface RestoredDraft {
  text: string;
  id: number;
}

// eslint-disable-next-line react-refresh/only-export-components
export function shouldSubmitChatInputKeyDown(e: {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  if (e.isComposing || e.keyCode === 229) {
    return false;
  }
  return e.key === "Enter" && !e.shiftKey;
}

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled: boolean;
  isBusy?: boolean;
  isStreaming?: boolean;
  onStop?: () => void;
  onFocus?: () => void;
  autoFocus?: boolean;
  restoredDraft?: RestoredDraft | null;
}

export const ChatInput = memo(function ChatInput({
  onSend,
  disabled,
  isBusy = false,
  isStreaming = false,
  onStop,
  onFocus,
  autoFocus,
  restoredDraft = null,
}: ChatInputProps) {
  const textareaId = useId();
  const [input, setInput] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [lastRestoredId, setLastRestoredId] = useState<number | null>(null);
  const consumedRestoreFocusIdRef = useRef<number | null>(null);
  const hasGrownRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  if (restoredDraft && restoredDraft.id !== lastRestoredId) {
    setLastRestoredId(restoredDraft.id);
    if (!input.trim()) {
      setInput(restoredDraft.text.slice(0, MAX_CHAT_MESSAGE_LENGTH));
    }
  }

  const resizeTextarea = useCallback(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    if (!textarea.value) {
      if (hasGrownRef.current) {
        textarea.style.height = "auto";
        hasGrownRef.current = false;
      }
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 150)}px`;
    hasGrownRef.current = true;
  }, []);

  useEffect(() => {
    if (lastRestoredId === null || consumedRestoreFocusIdRef.current === lastRestoredId) return;
    resizeTextarea();
    if (disabled) return;
    consumedRestoreFocusIdRef.current = lastRestoredId;
    if (hasOpenModalOverlay() || isCoarsePointer()) return;
    inputRef.current?.focus();
  }, [lastRestoredId, disabled, resizeTextarea]);

  useEffect(() => {
    if (!autoFocus || disabled || hasOpenModalOverlay() || isCoarsePointer()) return;
    if (typeof document === "undefined") return;
    if (document.activeElement !== document.body && document.activeElement !== null) {
      return;
    }
    inputRef.current?.focus();
  }, [autoFocus, disabled]);

  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea || typeof ResizeObserver === "undefined") return;
    let lastWidth: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const width = entry.contentRect.width;
      if (lastWidth === null) {
        lastWidth = width;
        return;
      }
      if (width !== lastWidth) {
        lastWidth = width;
        if (!textarea.value) {
          if (hasGrownRef.current) {
            textarea.style.height = "auto";
            hasGrownRef.current = false;
          }
          return;
        }
        resizeTextarea();
      }
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [resizeTextarea]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    resizeTextarea();
  };

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!input.trim() || disabled) return;
      onSend(input.trim());
      setInput("");
      if (inputRef.current && hasGrownRef.current) {
        inputRef.current.style.height = "auto";
        hasGrownRef.current = false;
      }
    },
    [input, disabled, onSend],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      shouldSubmitChatInputKeyDown({
        key: e.key,
        shiftKey: e.shiftKey,
        isComposing: e.nativeEvent.isComposing,
        keyCode: e.keyCode,
      })
    ) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const showCharCounter = input.length >= CHAR_COUNT_WARNING_THRESHOLD;
  const isAtCharLimit = input.length >= MAX_CHAT_MESSAGE_LENGTH;

  return (
    <div className="w-full">
      <div
        className={cn(
          "relative rounded-3xl bg-surface transition-[background-color,box-shadow] duration-200",
          isFocused && !disabled
            ? "bg-white shadow-md ring-2 ring-purple-text/80"
            : !disabled && "hover:bg-surface-hover",
        )}
      >
        <form onSubmit={handleSubmit} className="flex px-4 py-2 min-h-[48px] items-end relative">
          <textarea
            id={textareaId}
            data-chat-input=""
            name="chat-message"
            aria-label="Message input"
            ref={inputRef}
            value={input}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setIsFocused(true);
              onFocus?.();
            }}
            onBlur={() => setIsFocused(false)}
            placeholder="Ask about tasks, notes, or goals…"
            disabled={disabled}
            maxLength={MAX_CHAT_MESSAGE_LENGTH}
            rows={1}
            className="flex-1 resize-none bg-transparent text-gray-900 placeholder:text-ink-faded focus:outline-none disabled:opacity-50 py-1.5 px-2 text-base sm:text-[15px] leading-relaxed self-center max-h-[150px] overflow-y-auto w-full"
            style={{ minHeight: "24px" }}
          />

          {isStreaming && onStop ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop response"
              title="Stop streaming"
              className="h-11 w-11 [@media(pointer:fine)]:h-9 [@media(pointer:fine)]:w-9 flex items-center justify-center rounded-full flex-shrink-0 ml-2 mb-[2px] bg-red-600 text-white hover:bg-red-700 transition-[background-color,transform] duration-200 active:scale-95"
            >
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send message"
              disabled={!input.trim() || disabled}
              className={cn(
                "h-11 w-11 [@media(pointer:fine)]:h-9 [@media(pointer:fine)]:w-9 flex items-center justify-center rounded-full flex-shrink-0 ml-2 mb-[2px] transition-[background-color,color,transform] duration-200",
                input.trim() && !disabled
                  ? "bg-ink text-white hover:bg-ink-hover scale-100"
                  : "bg-transparent text-gray-400 cursor-not-allowed scale-95",
              )}
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          )}
        </form>
      </div>
      <div
        className={cn(
          "mt-2 items-center justify-center relative min-h-[16px]",
          showCharCounter ? "flex" : "hidden sm:flex",
        )}
      >
        <p className="text-[11px] text-gray-500 text-center hidden sm:block">
          <kbd className="px-1 py-0.5 rounded bg-gray-100 text-gray-600 font-mono text-[10px]">
            Enter
          </kbd>{" "}
          to send
          <span className="mx-1.5 text-ink-faded" aria-hidden="true">
            &middot;
          </span>
          <kbd className="px-1 py-0.5 rounded bg-gray-100 text-gray-600 font-mono text-[10px]">
            Shift + Enter
          </kbd>{" "}
          for new line
        </p>
        {showCharCounter && (
          <span
            aria-live="polite"
            className={cn(
              "text-[11px] tabular-nums sm:absolute sm:right-2",
              isAtCharLimit ? "text-red-600 font-medium" : "text-gray-500",
            )}
          >
            {input.length.toLocaleString()} / {MAX_CHAT_MESSAGE_LENGTH.toLocaleString()}
          </span>
        )}
      </div>
    </div>
  );
});
