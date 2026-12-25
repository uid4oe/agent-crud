import type { AgentTrace } from "../../types";
import type { DemoStore } from "../demo-store";
import { DEFAULT_DEMO_CHUNK_DELAY_MS, type DemoStreamChunk } from "./constants";
import {
  runCompoundCreationDelegate,
  runCrossDomainDelegate,
} from "./delegates/cross-domain.delegate";
import { runGoalDelegate } from "./delegates/goal.delegate";
import { runNoteDelegate } from "./delegates/note.delegate";
import { runTaskDelegate } from "./delegates/task.delegate";
import { extractConversationContext, formatRouteRationale, routePrompt } from "./router";
import { type AgentResponse, formatEntityCards } from "./types";

export { DEFAULT_DEMO_CHUNK_DELAY_MS, type DemoStreamChunk };

export interface ExecuteTurnResult {
  response: AgentResponse;
  trace: AgentTrace;
  fullContent: string;
  conversationId: string;
}

function generateConversationTitle(userMessage: string): string {
  const cleaned = userMessage
    .replace(/["'\u201c\u201d\u2018\u2019]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned || userMessage.replace(/\s+/g, " ").trim() || "New Conversation";
  if (base.length <= 48) return base;
  return `${base.slice(0, 45).trim()}...`;
}

function buildRunningTrace(trace: AgentTrace): AgentTrace {
  return {
    ...trace,
    totalDurationMs: 6,
    tools: trace.tools.map((tool) => ({
      id: tool.id,
      toolName: tool.toolName,
      agentName: tool.agentName,
      domain: tool.domain,
      access: tool.access,
      crossDomain: tool.crossDomain,
      argsSummary: tool.argsSummary,
      status: "running",
      durationMs: 0,
    })),
  };
}

/**
 * Route, execute tools, and assemble response + trace without persisting the
 * assistant message yet so streaming cancellation never persists unstreamed replies.
 */
function prepareAgentTurn(
  store: DemoStore,
  conversationId: string,
  userMessage: string,
  now: Date = new Date(),
): ExecuteTurnResult {
  const trimmed = userMessage.trim();
  const conversation = store.getConversation(conversationId);
  if (!conversation) {
    throw new Error(`Conversation not found: ${conversationId}`);
  }
  const history = store.getMessages(conversationId);
  const context = extractConversationContext(history);

  // Persist user message and set concise conversation title on turn 1
  const savedUserMsg = store.addMessage(conversationId, "user", trimmed);
  if (!savedUserMsg) {
    throw new Error(`Conversation not found: ${conversationId}`);
  }
  if (!conversation.title || conversation.title === "New Conversation") {
    store.updateConversationTitle(conversationId, generateConversationTitle(trimmed));
  }

  const decision = routePrompt(trimmed, history, store);

  let response: AgentResponse;
  if (decision.reason === "standalone-negation") {
    response = {
      agent: "RouterAgent",
      markdown: "Understood — no changes were made to your workspace.",
      cards: [],
      tools: [],
    };
  } else if (decision.compound) {
    response = runCompoundCreationDelegate(decision.compound, store, context, now);
  } else {
    switch (decision.agent) {
      case "TaskAgent":
        response = runTaskDelegate(decision.cleanedPrompt, store, context, now);
        break;
      case "NoteAgent":
        response = runNoteDelegate(decision.cleanedPrompt, store, context, now);
        break;
      case "GoalAgent":
        response = runGoalDelegate(decision.cleanedPrompt, store, context, now);
        break;
      default:
        response = runCrossDomainDelegate(decision.cleanedPrompt, store, context, now);
        break;
    }
  }

  const toolDurationSum = response.tools.reduce((acc, tool) => acc + tool.durationMs, 0);
  const trace: AgentTrace = {
    version: 1,
    routedAgent: response.agent,
    rationale: formatRouteRationale(decision, context),
    ...(decision.isFollowUp ? { isFollowUp: true } : {}),
    crossDomain: decision.isCrossDomain || response.tools.some((tool) => tool.crossDomain),
    totalDurationMs: toolDurationSum + 8,
    tools: response.tools,
  };

  const routingTag = `<routing-info>${response.agent}</routing-info>`;
  const cardBlock = response.cards.length > 0 ? `\n\n${formatEntityCards(response.cards)}` : "";
  const traceBlock = `\n\n<agent-trace>${JSON.stringify(trace)}</agent-trace>`;
  const fullContent = `${routingTag}\n${response.markdown}${cardBlock}${traceBlock}`;

  return {
    response,
    trace,
    fullContent,
    conversationId,
  };
}

/**
 * Execute one synchronous turn of the simulated multi-agent engine against
 * `DemoStore`, mutating entities directly and persisting conversation history.
 */
export function executeAgentTurn(
  store: DemoStore,
  conversationId: string,
  userMessage: string,
  now: Date = new Date(),
): ExecuteTurnResult {
  const prepared = prepareAgentTurn(store, conversationId, userMessage, now);
  store.addMessage(conversationId, "model", prepared.fullContent);
  return prepared;
}

/** Split markdown prose into natural word-level streaming chunks (preserving whitespace). */
function tokenizeForStream(markdown: string): string[] {
  return markdown.match(/\S+\s*/g) ?? [markdown];
}

export interface StreamTurnOptions {
  chunkDelayMs?: number;
  now?: Date;
  onChunk: (chunk: DemoStreamChunk) => void;
  onComplete: () => void;
  onError?: (error: Error) => void;
}

interface QueuedEmission {
  text: string;
  trace?: AgentTrace;
  nextDelayMs: number;
}

/**
 * Stream an agent turn smoothly with progressive trace updates and cancellable timers.
 * Emits Step 1 (routing pill + running tool trace), Step 2 (completed tool trace),
 * streams prose chunks, appends entity cards + trace tag, and persists the assistant
 * message ONLY on clean completion so cancelling mid-stream never saves unstreamed text.
 */
export function streamAgentTurn(
  store: DemoStore,
  conversationId: string,
  userMessage: string,
  options: StreamTurnOptions,
): () => void {
  const { chunkDelayMs = DEFAULT_DEMO_CHUNK_DELAY_MS, now, onChunk, onComplete, onError } = options;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribeReset: (() => void) | null = null;
  let unsubscribeDeleted: (() => void) | null = null;

  const detachStoreListeners = () => {
    if (unsubscribeReset) {
      unsubscribeReset();
      unsubscribeReset = null;
    }
    if (unsubscribeDeleted) {
      unsubscribeDeleted();
      unsubscribeDeleted = null;
    }
  };

  const cleanup = () => {
    cancelled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    detachStoreListeners();
  };

  // Subscribe synchronously so a mid-stream reset or conversation deletion cancels pending timers immediately
  unsubscribeReset = store.subscribeReset(cleanup);
  unsubscribeDeleted = store.subscribeConversationDeleted((deletedId) => {
    if (deletedId === conversationId) {
      cleanup();
    }
  });

  const buildEmissionQueue = (prepared: ExecuteTurnResult): QueuedEmission[] => {
    const routingHeader = `<routing-info>${prepared.response.agent}</routing-info>\n`;
    const proseChunks = tokenizeForStream(prepared.response.markdown);
    const cardSuffix =
      prepared.response.cards.length > 0 ? `\n\n${formatEntityCards(prepared.response.cards)}` : "";
    const traceSuffix = `\n\n<agent-trace>${JSON.stringify(prepared.trace)}</agent-trace>`;
    const traceDelay = chunkDelayMs <= 0 ? 0 : Math.min(Math.max(chunkDelayMs * 4, 30), 280);

    const queue: QueuedEmission[] = [];

    if (prepared.trace.tools.length > 0) {
      queue.push({
        text: routingHeader,
        trace: buildRunningTrace(prepared.trace),
        nextDelayMs: traceDelay,
      });
      queue.push({
        text: "",
        trace: prepared.trace,
        nextDelayMs: Math.min(chunkDelayMs * 2, 120),
      });
    } else {
      queue.push({
        text: routingHeader,
        trace: prepared.trace,
        nextDelayMs: Math.min(chunkDelayMs * 2, 120),
      });
    }

    for (const piece of proseChunks) {
      queue.push({ text: piece, nextDelayMs: chunkDelayMs });
    }

    queue.push({
      text: `${cardSuffix}${traceSuffix}`,
      nextDelayMs: chunkDelayMs,
    });

    return queue;
  };

  const startDelay = chunkDelayMs <= 0 ? 0 : Math.min(chunkDelayMs * 2, 160);

  timer = setTimeout(() => {
    timer = null;
    if (cancelled) return;

    let prepared: ExecuteTurnResult;
    try {
      prepared = prepareAgentTurn(store, conversationId, userMessage, now);
    } catch (err) {
      cleanup();
      onError?.(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    if (cancelled) return;

    const emissionQueue = buildEmissionQueue(prepared);

    if (chunkDelayMs <= 0) {
      for (const item of emissionQueue) {
        if (cancelled) return;
        onChunk({
          text: item.text,
          done: false,
          conversationId,
          ...(item.trace ? { trace: item.trace } : {}),
        });
      }
      if (cancelled) return;
      const saved = store.addMessage(conversationId, "model", prepared.fullContent);
      if (!saved || cancelled) {
        cleanup();
        return;
      }
      onChunk({ text: "", done: true, conversationId, trace: prepared.trace });
      detachStoreListeners();
      if (!cancelled) {
        onComplete();
      }
      return;
    }

    let index = 0;
    const emitNext = () => {
      timer = null;
      if (cancelled) return;

      if (index < emissionQueue.length) {
        const item = emissionQueue[index];
        index++;
        onChunk({
          text: item.text,
          done: false,
          conversationId,
          ...(item.trace ? { trace: item.trace } : {}),
        });
        if (cancelled) return;
        timer = setTimeout(emitNext, item.nextDelayMs);
        return;
      }

      const saved = store.addMessage(conversationId, "model", prepared.fullContent);
      if (!saved || cancelled) {
        cleanup();
        return;
      }
      onChunk({ text: "", done: true, conversationId, trace: prepared.trace });
      detachStoreListeners();
      if (!cancelled) {
        onComplete();
      }
    };

    emitNext();
  }, startDelay);

  return cleanup;
}
