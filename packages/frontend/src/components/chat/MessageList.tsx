import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DisplayMessage } from "../../hooks/useChat";
import { getScrollBehavior } from "../../lib/dom";
import { AgentIcon } from "./AgentIcon";
import { LoadingDots } from "./LoadingDots";
import { MessageBubble } from "./MessageBubble";
import {
  advanceCompletionAnnouncementTracker,
  advanceUserSendTracker,
  type CompletionAnnouncementTracker,
  computeNextNearBottom,
  findChatScrollContainer,
  shouldShowJumpToLatest,
  type UserSendTracker,
} from "./message-list.helpers";

interface MessageListProps {
  messages: DisplayMessage[] | undefined;
  isSending: boolean;
  conversationId?: string | null;
}

export function MessageList({ messages, isSending, conversationId }: MessageListProps) {
  const endRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const lastScrollHeightRef = useRef(0);
  const lastAutoScrollHeightRef = useRef(0);
  const prefersReducedMotionRef = useRef(false);
  const showJumpToLatestRef = useRef(false);
  const sendTrackerRef = useRef<UserSendTracker>({
    conversationId: undefined,
    acknowledgedUserCount: 0,
    hadOptimisticUser: false,
  });
  const [prevConvId, setPrevConvId] = useState(conversationId);
  const [traceExpandedByTurn, setTraceExpandedByTurn] = useState<Record<string, boolean>>({});
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [completionTracker, setCompletionTracker] = useState<CompletionAnnouncementTracker>(() =>
    advanceCompletionAnnouncementTracker(
      {
        conversationId: undefined,
        wasStreaming: false,
        streamingModelIndex: null,
        announcement: "",
      },
      conversationId,
      messages,
    ),
  );

  // Reset per-conversation overrides when switching conversations
  if (conversationId !== prevConvId) {
    setPrevConvId(conversationId);
    if (Object.keys(traceExpandedByTurn).length > 0) {
      setTraceExpandedByTurn({});
    }
    if (showJumpToLatest) {
      setShowJumpToLatest(false);
    }
  }

  const nextCompletionTracker = advanceCompletionAnnouncementTracker(
    completionTracker,
    conversationId,
    messages,
  );
  if (nextCompletionTracker !== completionTracker) {
    setCompletionTracker(nextCompletionTracker);
  }

  useEffect(() => {
    showJumpToLatestRef.current = showJumpToLatest;
  }, [showJumpToLatest]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    prefersReducedMotionRef.current = mql.matches;
    const handleChange = (event: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = event.matches;
    };
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", handleChange);
      return () => mql.removeEventListener("change", handleChange);
    }
  }, []);

  const updateShowJumpToLatest = useCallback((next: boolean) => {
    if (showJumpToLatestRef.current === next) return;
    showJumpToLatestRef.current = next;
    setShowJumpToLatest(next);
  }, []);

  const handleTraceExpandedChange = useCallback((turnKey: string, nextExpanded: boolean) => {
    setTraceExpandedByTurn((prev) => ({ ...prev, [turnKey]: nextExpanded }));
  }, []);

  const handleJumpToLatest = useCallback(() => {
    const container = findChatScrollContainer(endRef.current);
    isNearBottomRef.current = true;
    updateShowJumpToLatest(false);
    if (!container) return;

    const behavior = getScrollBehavior();
    const { scrollTop, scrollHeight, clientHeight } = container;
    const targetTop = Math.max(0, scrollHeight - clientHeight);
    lastScrollTopRef.current = scrollTop;
    lastScrollHeightRef.current = scrollHeight;

    if (typeof container.scrollTo === "function") {
      container.scrollTo({ top: targetTop, behavior });
    } else {
      container.scrollTop = targetTop;
    }

    lastAutoScrollHeightRef.current = scrollHeight;
    if (behavior === "auto") {
      lastScrollTopRef.current = container.scrollTop;
    }
  }, [updateShowJumpToLatest]);

  const hasContent = Boolean(messages?.length || isSending);
  const hasStreamingMessage = Boolean(messages?.some((msg) => msg.isStreaming));

  useEffect(() => {
    if (!hasContent) return;
    const container = findChatScrollContainer(endRef.current);
    if (!container) return;

    const initial = {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
    };
    lastScrollTopRef.current = initial.scrollTop;
    lastScrollHeightRef.current = initial.scrollHeight;

    let scrollRafId: number | null = null;
    let pendingJump: boolean | null = null;

    const flushScrollState = () => {
      scrollRafId = null;
      if (pendingJump !== null) {
        const nextJump = isNearBottomRef.current ? false : pendingJump;
        pendingJump = null;
        updateShowJumpToLatest(nextJump);
      }
    };

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const nextNearBottom = computeNextNearBottom({
        isNearBottom: isNearBottomRef.current,
        scrollTop,
        prevScrollTop: lastScrollTopRef.current,
        scrollHeight,
        prevScrollHeight: lastScrollHeightRef.current,
        clientHeight,
      });
      isNearBottomRef.current = nextNearBottom;
      if (scrollHeight < lastAutoScrollHeightRef.current) {
        lastAutoScrollHeightRef.current = scrollHeight;
      }
      lastScrollTopRef.current = scrollTop;
      lastScrollHeightRef.current = scrollHeight;

      const nextJump = shouldShowJumpToLatest({
        isNearBottom: nextNearBottom,
        scrollTop,
        scrollHeight,
        clientHeight,
      });
      if (nextJump === showJumpToLatestRef.current && pendingJump === null) {
        return;
      }
      pendingJump = nextJump;
      if (typeof requestAnimationFrame === "function") {
        if (scrollRafId === null) {
          scrollRafId = requestAnimationFrame(flushScrollState);
        }
      } else {
        flushScrollState();
      }
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", handleScroll);
      if (scrollRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(scrollRafId);
      }
    };
  }, [hasContent, conversationId, updateShowJumpToLatest]);

  useEffect(() => {
    if (!hasContent) return;
    const container = findChatScrollContainer(endRef.current);
    if (!container) return;

    const { next, isNewConversation, isNewUserSend } = advanceUserSendTracker(
      sendTrackerRef.current,
      conversationId,
      messages,
    );
    sendTrackerRef.current = next;

    if (isNewConversation || isNewUserSend) {
      isNearBottomRef.current = true;
      lastAutoScrollHeightRef.current = 0;
      updateShowJumpToLatest(false);
    }

    if (!isNearBottomRef.current) {
      if (showJumpToLatestRef.current) {
        return;
      }
      const rafId =
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(() => {
              const { scrollTop, scrollHeight, clientHeight } = container;
              updateShowJumpToLatest(
                shouldShowJumpToLatest({
                  isNearBottom: isNearBottomRef.current,
                  scrollTop,
                  scrollHeight,
                  clientHeight,
                }),
              );
            })
          : null;
      return () => {
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
        }
      };
    }

    const { scrollTop, scrollHeight, clientHeight } = container;

    // During mid-line streaming tokens where content height hasn't grown, skip redundant
    // scrollTo calls so gentle upward trackpad scrolls unpin without being snapped back.
    if (
      hasStreamingMessage &&
      !isNewConversation &&
      !isNewUserSend &&
      scrollHeight <= lastAutoScrollHeightRef.current
    ) {
      lastAutoScrollHeightRef.current = scrollHeight;
      return;
    }

    const behavior: ScrollBehavior =
      prefersReducedMotionRef.current || hasStreamingMessage || isNewConversation
        ? "auto"
        : "smooth";

    const targetTop = Math.max(0, scrollHeight - clientHeight);
    lastScrollTopRef.current = scrollTop;
    lastScrollHeightRef.current = scrollHeight;

    if (typeof container.scrollTo === "function") {
      container.scrollTo({ top: targetTop, behavior });
    } else {
      container.scrollTop = targetTop;
    }

    lastAutoScrollHeightRef.current = scrollHeight;
    if (behavior === "auto") {
      lastScrollTopRef.current = container.scrollTop;
    }
  }, [
    messages,
    isSending,
    conversationId,
    hasContent,
    hasStreamingMessage,
    updateShowJumpToLatest,
  ]);

  if (!hasContent) {
    return null;
  }

  // Pair each message with its stable turn index so bubbles and trace expand state survive
  // optimistic/streaming -> settled -> persisted UUID transitions without remounting.
  let modelTurnIdx = 0;
  let userTurnIdx = 0;

  return (
    <>
      <div
        role="log"
        aria-label="Conversation messages"
        aria-live="off"
        aria-busy={hasStreamingMessage}
        className="space-y-8 flex flex-col w-full py-2 relative"
      >
        <h2 className="sr-only">Conversation messages</h2>
        {messages?.map((msg) => {
          if (msg.role === "model") {
            const turnKey = `model-${modelTurnIdx++}`;
            const expanded = Object.prototype.hasOwnProperty.call(traceExpandedByTurn, turnKey)
              ? traceExpandedByTurn[turnKey]
              : null;
            return (
              <MessageBubble
                key={`${conversationId ?? "new"}-${turnKey}`}
                msg={msg}
                turnKey={turnKey}
                traceExpanded={expanded}
                onTraceExpandedChange={handleTraceExpandedChange}
              />
            );
          }
          return (
            <MessageBubble key={`${conversationId ?? "new"}-user-${userTurnIdx++}`} msg={msg} />
          );
        })}

        {isSending && !hasStreamingMessage && (
          <div className="flex justify-start w-full group animate-message-in">
            <AgentIcon className="flex-shrink-0 mr-3 mt-0.5" pulse />
            <div className="pt-0.5">
              <LoadingDots />
            </div>
          </div>
        )}

        {showJumpToLatest && (
          <div className="sticky bottom-3 z-10 flex justify-center pointer-events-none !mt-4">
            <button
              type="button"
              onClick={handleJumpToLatest}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-[32px] bg-white/95 backdrop-blur-sm border border-gray-200 shadow-sm text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface rounded-full transition-[color,background-color,transform] duration-150 active:scale-[0.98]"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jump to latest</span>
            </button>
          </div>
        )}

        <div ref={endRef} />
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {nextCompletionTracker.announcement}
      </div>
    </>
  );
}
