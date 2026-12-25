import { parseMessageContent, stripCardTags } from "../lib/message-parser";
import type { AgentTrace, Message } from "../types";
import type { DisplayMessage } from "./useChatStream";

export type { DisplayMessage };

const EPOCH_ISO = new Date(0).toISOString();

export interface OptimisticUserMessage {
  conversationId: string | null;
  content: string;
}

export interface SettledTurn {
  conversationId: string;
  userContent: string | null;
  modelContent: string;
  trace: AgentTrace | null;
  baselineMessageCount?: number;
}

export interface MergeChatMessagesParams {
  messages: readonly Message[] | undefined;
  baseMessages?: readonly DisplayMessage[] | undefined;
  activeConversationId: string | null;
  isCreating: boolean;
  optimisticUserMessage: OptimisticUserMessage | null;
  settledTurns?: readonly SettledTurn[];
  streamingConversationId: string | null;
  streamingMessage: DisplayMessage | null;
  streamingTrace: AgentTrace | null;
}

const historicalMessageCache = new WeakMap<Message, DisplayMessage>();
const optimisticMessageCache = new WeakMap<OptimisticUserMessage, DisplayMessage>();
const settledMessageCache = new WeakMap<
  SettledTurn,
  { idx: number; user?: DisplayMessage; model: DisplayMessage }
>();

function toHistoricalDisplayMessage(msg: Message): DisplayMessage {
  if (msg.isStreaming === false) {
    return msg;
  }
  const cached = historicalMessageCache.get(msg);
  if (
    cached &&
    cached.id === msg.id &&
    cached.role === msg.role &&
    cached.content === msg.content &&
    cached.createdAt === msg.createdAt
  ) {
    return cached;
  }
  const normalized: DisplayMessage = { ...msg, isStreaming: false };
  historicalMessageCache.set(msg, normalized);
  return normalized;
}

export function toBaseDisplayMessages(
  messages: readonly Message[] | undefined,
): readonly DisplayMessage[] | undefined {
  if (!messages) return undefined;
  return messages.map(toHistoricalDisplayMessage);
}

function getCachedOptimisticDisplayMessage(optimistic: OptimisticUserMessage): DisplayMessage {
  const cached = optimisticMessageCache.get(optimistic);
  if (cached && cached.content === optimistic.content) {
    return cached;
  }
  const next: DisplayMessage = {
    id: "optimistic-user",
    role: "user",
    content: optimistic.content,
    createdAt: EPOCH_ISO,
    isStreaming: false,
  };
  optimisticMessageCache.set(optimistic, next);
  return next;
}

function getCachedSettledDisplayMessages(
  turn: SettledTurn,
  idx: number,
): { user?: DisplayMessage; model: DisplayMessage } {
  const cached = settledMessageCache.get(turn);
  if (
    cached &&
    cached.idx === idx &&
    cached.model.content === turn.modelContent &&
    cached.model.trace === turn.trace &&
    (cached.user?.content ?? null) === turn.userContent
  ) {
    return cached;
  }
  const idSuffix = idx === 0 ? "" : `-${idx}`;
  const entry: { idx: number; user?: DisplayMessage; model: DisplayMessage } = {
    idx,
    ...(turn.userContent !== null
      ? {
          user: {
            id: `settled-user${idSuffix}`,
            role: "user",
            content: turn.userContent,
            createdAt: EPOCH_ISO,
            isStreaming: false,
          },
        }
      : {}),
    model: {
      id: `settled-model${idSuffix}`,
      role: "model",
      content: turn.modelContent,
      createdAt: EPOCH_ISO,
      isStreaming: false,
      trace: turn.trace,
    },
  };
  settledMessageCache.set(turn, entry);
  return entry;
}

export function isSettledTurnPersisted(
  messages: readonly Message[] | undefined,
  settledTurn: SettledTurn,
): boolean {
  if (!messages || messages.length === 0) return false;

  const baseline = settledTurn.baselineMessageCount;
  if (baseline !== undefined) {
    if (messages.length <= baseline) {
      return false;
    }

    const expectedMinCount = baseline + (settledTurn.userContent !== null ? 2 : 1);
    const tail = messages.slice(baseline);
    const hasModelInTail = tail.some((m) => m.role === "model");
    if (!hasModelInTail) {
      return false;
    }

    if (messages.length >= expectedMinCount) {
      return true;
    }

    return tail.some((m) => m.role === "model" && m.content === settledTurn.modelContent);
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== "model" || msg.content !== settledTurn.modelContent) {
      continue;
    }
    if (settledTurn.userContent === null) {
      return true;
    }
    const prevMsg = messages[i - 1];
    if (prevMsg?.role === "user" && prevMsg.content === settledTurn.userContent) {
      return true;
    }
  }

  return false;
}

export function isSettledUserInServer(
  messages: readonly Message[],
  settledTurn: SettledTurn,
): boolean {
  if (settledTurn.userContent === null) return false;
  const lastMsg = messages[messages.length - 1];
  const baseline = settledTurn.baselineMessageCount;
  return (
    lastMsg?.role === "user" &&
    lastMsg.content === settledTurn.userContent &&
    (baseline === undefined || messages.length > baseline)
  );
}

export function computeBaselineMessageCount(
  cachedMessages: readonly Message[] | undefined,
  conversationId: string,
  priorSettled: SettledTurn | readonly SettledTurn[] | null,
): number | undefined {
  if (!cachedMessages) {
    return undefined;
  }

  const priorTurns = Array.isArray(priorSettled)
    ? priorSettled
    : priorSettled
      ? [priorSettled]
      : [];

  let baseline = cachedMessages.length;
  for (const turn of priorTurns) {
    if (turn.conversationId !== conversationId || isSettledTurnPersisted(cachedMessages, turn)) {
      continue;
    }
    baseline = Math.max(baseline, turn.baselineMessageCount ?? 0);
    const userAlreadyInServer = isSettledUserInServer(cachedMessages, turn);
    baseline += turn.userContent !== null && !userAlreadyInServer ? 2 : 1;
  }

  return baseline;
}

export function mergeChatMessages({
  messages,
  baseMessages,
  activeConversationId,
  isCreating,
  optimisticUserMessage,
  settledTurns,
  streamingConversationId,
  streamingMessage,
  streamingTrace,
}: MergeChatMessagesParams): DisplayMessage[] | undefined {
  const matchesOptimistic =
    optimisticUserMessage !== null &&
    (activeConversationId !== null
      ? optimisticUserMessage.conversationId === activeConversationId
      : optimisticUserMessage.conversationId === null && isCreating);
  const matchesStreaming =
    streamingMessage !== null &&
    activeConversationId !== null &&
    streamingConversationId === activeConversationId;

  const activeSettledTurns =
    activeConversationId === null
      ? []
      : (settledTurns ?? []).filter(
          (turn) =>
            turn.conversationId === activeConversationId && !isSettledTurnPersisted(messages, turn),
        );

  const hasSettled = activeSettledTurns.length > 0;

  if (!messages && !baseMessages && !matchesOptimistic && !matchesStreaming && !hasSettled) {
    return undefined;
  }

  const resolvedBase = baseMessages ?? toBaseDisplayMessages(messages) ?? [];
  const result: DisplayMessage[] = [...resolvedBase];

  for (let idx = 0; idx < activeSettledTurns.length; idx++) {
    const turn = activeSettledTurns[idx];
    const cachedSettled = getCachedSettledDisplayMessages(turn, idx);
    if (cachedSettled.user && !isSettledUserInServer(result, turn)) {
      result.push(cachedSettled.user);
    }
    result.push(cachedSettled.model);
  }

  if (matchesOptimistic && optimisticUserMessage) {
    const lastMsg = result[result.length - 1];
    const alreadyInServer =
      lastMsg?.role === "user" && lastMsg.content === optimisticUserMessage.content;
    if (!alreadyInServer) {
      result.push(getCachedOptimisticDisplayMessage(optimisticUserMessage));
    }
  }

  if (matchesStreaming && streamingMessage) {
    result.push(
      streamingMessage.trace === streamingTrace
        ? streamingMessage
        : { ...streamingMessage, trace: streamingTrace },
    );
  }

  return result;
}

export type DetectedDomain = "tasks" | "notes" | "goals";

export interface DetectedEntities {
  primaryDomain: DetectedDomain;
  entityIdsByDomain: Partial<Record<DetectedDomain, string[]>>;
}

const DOMAIN_KEYWORDS: { domain: DetectedDomain; patterns: RegExp }[] = [
  { domain: "goals", patterns: /\b(goal|goals|milestone|milestones|progress)\b/i },
  { domain: "tasks", patterns: /\b(task|tasks|todo|todos|to-do)\b/i },
  { domain: "notes", patterns: /\b(note|notes)\b/i },
];

const CARD_TYPE_TO_DOMAIN: Record<string, DetectedDomain> = {
  "task-card": "tasks",
  "note-card": "notes",
  "goal-card": "goals",
};

export function detectEntitiesFromContent(content: string): DetectedEntities | null {
  const segments = parseMessageContent(content);
  let primaryDomain: DetectedDomain | null = null;
  const entityIdsByDomain: Partial<Record<DetectedDomain, string[]>> = {};

  for (const seg of segments) {
    if (seg.type !== "text") {
      const domain = CARD_TYPE_TO_DOMAIN[seg.type];
      if (domain) {
        if (!primaryDomain) primaryDomain = domain;
        if (seg.data.id) {
          if (!entityIdsByDomain[domain]) entityIdsByDomain[domain] = [];
          entityIdsByDomain[domain]?.push(seg.data.id);
        }
      }
    }
  }

  // Fallback: infer domain from clean prose keywords when no card tags found
  if (!primaryDomain) {
    const cleanText = stripCardTags(content);
    for (const { domain, patterns } of DOMAIN_KEYWORDS) {
      if (patterns.test(cleanText)) {
        primaryDomain = domain;
        break;
      }
    }
  }

  return primaryDomain ? { primaryDomain, entityIdsByDomain } : null;
}

export function shouldRestoreFailedDraft(params: {
  failedConversationId: string | null | undefined;
  activeConversationId: string | null;
  alreadyPersisted?: boolean;
}): boolean {
  if (!params.failedConversationId || params.alreadyPersisted) {
    return false;
  }
  return params.failedConversationId === params.activeConversationId;
}

export function hasSettledChatMessages(messages: readonly DisplayMessage[] | undefined): boolean {
  return Boolean(
    messages?.some(
      (m) =>
        m.id !== "optimistic-user" &&
        m.id !== "streaming-loading" &&
        m.id !== "streaming-active" &&
        !m.isStreaming,
    ),
  );
}

export function executeStopDemo(params: {
  messages: readonly DisplayMessage[] | undefined;
  stopDemo: () => void;
  resetChatState: () => void;
  clearFilter: () => void;
  clearHighlight: () => void;
  closePanel: () => void;
  navigateToChatHome: () => void;
}): { keptConversation: boolean } {
  const keptConversation = hasSettledChatMessages(params.messages);
  params.stopDemo();
  params.clearFilter();
  params.clearHighlight();
  if (!keptConversation) {
    params.resetChatState();
    params.closePanel();
    params.navigateToChatHome();
  }
  return { keptConversation };
}

export interface CancelPendingConversationCreateParams {
  generation: number;
  activeCreateGen: number | null;
  resetCreateConversation: () => void;
  clearPendingOptimisticMessage: () => void;
}

export function cancelPendingConversationCreate({
  generation,
  activeCreateGen,
  resetCreateConversation,
  clearPendingOptimisticMessage,
}: CancelPendingConversationCreateParams): {
  cancelled: boolean;
  nextGeneration: number;
  nextActiveCreateGen: number | null;
} {
  if (activeCreateGen === null || activeCreateGen !== generation) {
    return {
      cancelled: false,
      nextGeneration: generation,
      nextActiveCreateGen: activeCreateGen,
    };
  }
  resetCreateConversation();
  clearPendingOptimisticMessage();
  return {
    cancelled: true,
    nextGeneration: generation + 1,
    nextActiveCreateGen: null,
  };
}
