import type { DisplayMessage } from "../../hooks/useChat";
import { findScrollContainer } from "../../lib/dom";
import { stripMarkdownLinks } from "../../lib/markdown";
import { stripCardTags } from "../../lib/message-parser";

const NEAR_BOTTOM_THRESHOLD_PX = 120;
const BOTTOM_CLAMP_TOLERANCE_PX = 2;

export function computeNextNearBottom(params: {
  isNearBottom: boolean;
  scrollTop: number;
  prevScrollTop: number;
  scrollHeight: number;
  prevScrollHeight: number;
  clientHeight: number;
}): boolean {
  const maxScrollTop = Math.max(0, params.scrollHeight - params.clientHeight);
  const distanceFromBottom = Math.max(0, maxScrollTop - params.scrollTop);
  const clampedByShrink =
    params.scrollHeight < params.prevScrollHeight &&
    distanceFromBottom <= BOTTOM_CLAMP_TOLERANCE_PX;
  const elasticBottomRebound =
    params.prevScrollTop > maxScrollTop && distanceFromBottom <= BOTTOM_CLAMP_TOLERANCE_PX;

  if (params.scrollTop < params.prevScrollTop && !clampedByShrink && !elasticBottomRebound) {
    return false;
  }
  if (distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX) {
    return true;
  }
  return params.isNearBottom;
}

export function shouldShowJumpToLatest(params: {
  isNearBottom: boolean;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  if (params.isNearBottom) return false;
  const maxScrollTop = Math.max(0, params.scrollHeight - params.clientHeight);
  return maxScrollTop - params.scrollTop > NEAR_BOTTOM_THRESHOLD_PX;
}

export interface UserSendTracker {
  conversationId: string | null | undefined;
  acknowledgedUserCount: number;
  hadOptimisticUser: boolean;
}

export function advanceUserSendTracker(
  prev: UserSendTracker,
  conversationId: string | null | undefined,
  messages: readonly DisplayMessage[] | undefined,
): { next: UserSendTracker; isNewConversation: boolean; isNewUserSend: boolean } {
  let persistedUserCount = 0;
  let hasOptimisticUser = false;

  if (messages) {
    for (const msg of messages) {
      if (msg.role !== "user") continue;
      if (msg.id === "optimistic-user") {
        hasOptimisticUser = true;
      } else {
        persistedUserCount += 1;
      }
    }
  }

  const totalUserCount = persistedUserCount + (hasOptimisticUser ? 1 : 0);
  const isNewConversation = prev.conversationId !== conversationId;

  if (isNewConversation) {
    return {
      isNewConversation: true,
      isNewUserSend: false,
      next: {
        conversationId,
        acknowledgedUserCount: totalUserCount,
        hadOptimisticUser: hasOptimisticUser,
      },
    };
  }

  const optimisticJustAdded = hasOptimisticUser && !prev.hadOptimisticUser;
  const unseenPersistedAdded = persistedUserCount > prev.acknowledgedUserCount;
  const isNewUserSend = optimisticJustAdded || unseenPersistedAdded;

  return {
    isNewConversation: false,
    isNewUserSend,
    next: {
      conversationId,
      acknowledgedUserCount: Math.max(prev.acknowledgedUserCount, totalUserCount),
      hadOptimisticUser: hasOptimisticUser,
    },
  };
}

export function findChatScrollContainer(anchor: HTMLElement | null): HTMLElement | null {
  return findScrollContainer(anchor, '[data-chat-scroll="true"]');
}

export function formatAssistantCompletionAnnouncement(rawContent: string, maxLength = 220): string {
  const withoutFences = stripCardTags(rawContent).replace(/```[\s\S]*?```/g, (block) =>
    block.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, ""),
  );
  const plain = stripMarkdownLinks(withoutFences)
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) {
    return "Assistant finished replying.";
  }

  const excerpt = plain.length > maxLength ? `${plain.slice(0, maxLength - 1).trimEnd()}…` : plain;
  return `Assistant replied: ${excerpt}`;
}

export interface CompletionAnnouncementTracker {
  conversationId: string | null | undefined;
  wasStreaming: boolean;
  streamingModelIndex: number | null;
  announcement: string;
}

export function advanceCompletionAnnouncementTracker(
  prev: CompletionAnnouncementTracker,
  conversationId: string | null | undefined,
  messages: readonly DisplayMessage[] | undefined,
): CompletionAnnouncementTracker {
  const modelMessages: DisplayMessage[] = [];
  let streamingModelIndex: number | null = null;

  if (messages) {
    for (const msg of messages) {
      if (msg.role !== "model") continue;
      if (msg.isStreaming) {
        streamingModelIndex = modelMessages.length;
      }
      modelMessages.push(msg);
    }
  }

  if (prev.conversationId !== conversationId) {
    return {
      conversationId,
      wasStreaming: streamingModelIndex !== null,
      streamingModelIndex,
      announcement: "",
    };
  }

  if (streamingModelIndex !== null) {
    if (prev.wasStreaming && prev.streamingModelIndex === streamingModelIndex) {
      return prev;
    }
    return {
      conversationId,
      wasStreaming: true,
      streamingModelIndex,
      announcement: "",
    };
  }

  if (prev.wasStreaming) {
    const completed =
      prev.streamingModelIndex !== null ? modelMessages[prev.streamingModelIndex] : undefined;
    const nextAnnouncement =
      completed && !completed.isStreaming
        ? formatAssistantCompletionAnnouncement(completed.content)
        : prev.announcement;
    return {
      conversationId,
      wasStreaming: false,
      streamingModelIndex: null,
      announcement: nextAnnouncement,
    };
  }

  return prev;
}
