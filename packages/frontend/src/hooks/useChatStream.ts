import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { trpc } from "../lib/trpc";
import type { AgentTrace, Message } from "../types";

export interface DisplayMessage extends Message {
  trace?: AgentTrace | null;
}

export interface UseChatStreamOptions {
  onComplete: (conversationId: string, finalContent: string, finalTrace: AgentTrace | null) => void;
  onCancel?: (conversationId: string | null) => void;
  onError?: (error: Error, conversationId: string | null) => void;
}

export interface StreamInput {
  conversationId: string;
  message: string;
}

export interface StreamRequest {
  runId: number;
  input: StreamInput;
}

export interface ChatStreamChunk {
  text: string;
  done: boolean;
  conversationId: string;
  trace?: AgentTrace;
}

export interface ChatStreamSnapshot {
  streamingContent: string;
  streamingTrace: AgentTrace | null;
  isStreaming: boolean;
  streamingRequest: StreamRequest | null;
}

const IDLE_SNAPSHOT: ChatStreamSnapshot = {
  streamingContent: "",
  streamingTrace: null,
  isStreaming: false,
  streamingRequest: null,
};

export function computeSubscriptionInputKey(input: StreamInput): string {
  return JSON.stringify([input.conversationId, input.message]);
}

export function shouldResetSameInputSubscription(
  prev: { runId: number; key: string } | null,
  next: StreamRequest | null,
): boolean {
  if (!prev || !next) return false;
  return prev.key === computeSubscriptionInputKey(next.input) && prev.runId !== next.runId;
}

export class ChatStreamController {
  private snapshot: ChatStreamSnapshot = IDLE_SNAPSHOT;
  private activeRunId = 0;
  private isStreaming = false;
  private streamingInput: StreamInput | null = null;
  private content = "";
  private trace: AgentTrace | null = null;
  private callbacks: UseChatStreamOptions;
  private readonly listeners = new Set<() => void>();

  constructor(callbacks: UseChatStreamOptions) {
    this.callbacks = callbacks;
  }

  setCallbacks(callbacks: UseChatStreamOptions): void {
    this.callbacks = callbacks;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ChatStreamSnapshot => this.snapshot;

  private emit(next: ChatStreamSnapshot): void {
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  startStream = (input: StreamInput): void => {
    const previousConvId =
      this.isStreaming || this.streamingInput !== null
        ? (this.streamingInput?.conversationId ?? null)
        : null;
    const nextRunId = this.activeRunId + 1;
    this.activeRunId = nextRunId;
    this.isStreaming = true;
    this.streamingInput = input;
    this.content = "";
    this.trace = null;

    this.emit({
      streamingContent: "",
      streamingTrace: null,
      isStreaming: true,
      streamingRequest: { runId: nextRunId, input },
    });

    if (previousConvId !== null && previousConvId !== input.conversationId) {
      this.callbacks.onCancel?.(previousConvId);
    }
  };

  cancelStream = (): void => {
    const wasStreaming = this.isStreaming || this.streamingInput !== null;
    const activeConvId = this.streamingInput?.conversationId ?? null;
    this.activeRunId += 1;
    this.isStreaming = false;
    this.streamingInput = null;
    this.content = "";
    this.trace = null;

    this.emit(IDLE_SNAPSHOT);

    if (wasStreaming) {
      this.callbacks.onCancel?.(activeConvId);
    }
  };

  handleStarted = (requestRunId: number | null): void => {
    if (requestRunId === null || requestRunId !== this.activeRunId) return;
    this.content = "";
    this.trace = null;
    this.emit({
      ...this.snapshot,
      streamingContent: "",
      streamingTrace: null,
    });
  };

  handleData = (requestRunId: number | null, data: ChatStreamChunk): void => {
    if (
      requestRunId === null ||
      requestRunId !== this.activeRunId ||
      !this.isStreaming ||
      this.streamingInput?.conversationId !== data.conversationId
    ) {
      return;
    }

    if (data.trace) {
      this.trace = data.trace;
    }

    if (data.text) {
      this.content += data.text;
    }

    if (data.done) {
      const finalContent = this.content;
      const finalTrace = data.trace ?? this.trace;
      this.isStreaming = false;
      this.streamingInput = null;
      this.content = "";
      this.trace = null;
      this.emit(IDLE_SNAPSHOT);
      this.callbacks.onComplete(data.conversationId, finalContent, finalTrace);
      return;
    }

    this.emit({
      ...this.snapshot,
      streamingContent: this.content,
      streamingTrace: this.trace,
    });
  };

  handleComplete = (requestRunId: number | null): void => {
    if (requestRunId === null || requestRunId !== this.activeRunId || !this.isStreaming) {
      return;
    }

    const activeConvId = this.streamingInput?.conversationId ?? null;
    this.isStreaming = false;
    this.streamingInput = null;
    this.content = "";
    this.trace = null;
    this.emit(IDLE_SNAPSHOT);
    this.callbacks.onCancel?.(activeConvId);
  };

  handleError = (requestRunId: number | null, error: unknown): void => {
    if (requestRunId === null || requestRunId !== this.activeRunId || !this.isStreaming) {
      return;
    }

    console.error("Streaming error:", error);
    const activeConvId = this.streamingInput?.conversationId ?? null;
    this.isStreaming = false;
    this.streamingInput = null;
    this.content = "";
    this.trace = null;
    this.emit(IDLE_SNAPSHOT);
    this.callbacks.onError?.(
      error instanceof Error ? error : new Error(String(error)),
      activeConvId,
    );
  };
}

export function useChatStream({
  onComplete,
  onCancel,
  onError: onErrorCallback,
}: UseChatStreamOptions) {
  const [controller] = useState(
    () =>
      new ChatStreamController({
        onComplete,
        onCancel,
        onError: onErrorCallback,
      }),
  );

  useEffect(() => {
    controller.setCallbacks({
      onComplete,
      onCancel,
      onError: onErrorCallback,
    });
  }, [controller, onComplete, onCancel, onErrorCallback]);

  const { streamingContent, streamingTrace, isStreaming, streamingRequest } = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  const requestRunId = streamingRequest?.runId ?? null;

  const { reset: resetSubscription } = trpc.agent.chatStream.useSubscription(
    streamingRequest?.input ?? (undefined as never),
    {
      enabled: Boolean(streamingRequest),
      onStarted: () => {
        controller.handleStarted(requestRunId);
      },
      onData: (data: ChatStreamChunk) => {
        controller.handleData(requestRunId, data);
      },
      onComplete: () => {
        controller.handleComplete(requestRunId);
      },
      onError: (error) => {
        controller.handleError(requestRunId, error);
      },
    },
  );

  const lastActiveSubscriptionRef = useRef<{ runId: number; key: string } | null>(null);

  useEffect(() => {
    if (!streamingRequest) {
      lastActiveSubscriptionRef.current = null;
      return;
    }

    const prev = lastActiveSubscriptionRef.current;
    const nextKey = computeSubscriptionInputKey(streamingRequest.input);
    lastActiveSubscriptionRef.current = { runId: streamingRequest.runId, key: nextKey };

    if (shouldResetSameInputSubscription(prev, streamingRequest)) {
      resetSubscription();
    }
  }, [streamingRequest, resetSubscription]);

  const streamingMessage: DisplayMessage | null = useMemo(() => {
    if (!isStreaming) return null;
    return {
      id: streamingContent || streamingTrace ? "streaming-active" : "streaming-loading",
      role: "model" as const,
      content: streamingContent,
      createdAt: new Date(0).toISOString(),
      isStreaming: true,
      trace: streamingTrace,
    };
  }, [isStreaming, streamingContent, streamingTrace]);

  return {
    streamingTrace,
    isStreaming,
    isWaitingForFirstChunk: isStreaming && !streamingContent && !streamingTrace,
    streamingConversationId: streamingRequest?.input.conversationId ?? null,
    startStream: controller.startStream,
    cancelStream: controller.cancelStream,
    streamingMessage,
  };
}
