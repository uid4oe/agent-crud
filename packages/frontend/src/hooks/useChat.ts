import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../app/providers/ToastProvider";
import { env } from "../config";
import { subscribeConversationDeleted } from "../demo/demo-store";
import { trpc } from "../lib/trpc";
import {
  cancelPendingConversationCreate,
  computeBaselineMessageCount,
  type DetectedDomain,
  type DetectedEntities,
  type DisplayMessage,
  detectEntitiesFromContent,
  isSettledTurnPersisted,
  isSettledUserInServer,
  type MergeChatMessagesParams,
  mergeChatMessages,
  type OptimisticUserMessage,
  type SettledTurn,
  shouldRestoreFailedDraft,
  toBaseDisplayMessages,
} from "./chat-messages";
import { useChatStream } from "./useChatStream";

export {
  computeBaselineMessageCount,
  type DetectedDomain,
  type DetectedEntities,
  type DisplayMessage,
  detectEntitiesFromContent,
  isSettledTurnPersisted,
  type MergeChatMessagesParams,
  mergeChatMessages,
  type OptimisticUserMessage,
  type SettledTurn,
  shouldRestoreFailedDraft,
  toBaseDisplayMessages,
};

interface ChatOptions {
  onConversationChange?: (id: string | null) => void;
  initialConversationId?: string | null;
  routeKey?: string;
  onEntitiesDetected?: (detected: DetectedEntities) => void;
  onTurnCompleted?: (conversationId: string) => void;
  onChatError?: () => void;
  onCreateCancelled?: () => void;
  onDraftRestore?: (draft: string) => void;
}

export function useChat(options: ChatOptions = {}) {
  const {
    onConversationChange,
    initialConversationId,
    routeKey,
    onEntitiesDetected,
    onTurnCompleted,
    onChatError,
    onCreateCancelled,
    onDraftRestore,
  } = options;

  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [prevRoute, setPrevRoute] = useState({ initialConversationId, routeKey });
  const [optimisticUserMessage, setOptimisticUserMessage] = useState<OptimisticUserMessage | null>(
    null,
  );
  const [settledTurns, setSettledTurns] = useState<SettledTurn[]>([]);
  const settledTurnsRef = useRef<SettledTurn[]>([]);

  const generationRef = useRef(0);
  const activeCreateGenRef = useRef<number | null>(null);
  const activeTurnIdRef = useRef(0);
  const streamTurnIdRef = useRef(0);
  const pendingTurnRef = useRef<{
    conversationId: string;
    userContent: string;
    baselineMessageCount?: number;
  } | null>(null);
  const lastSelectedConversationRef = useRef<string | null>(null);
  const prevEffectRouteRef = useRef({ initialConversationId, routeKey });
  const onChatErrorRef = useRef(onChatError);
  const onEntitiesDetectedRef = useRef(onEntitiesDetected);
  const onTurnCompletedRef = useRef(onTurnCompleted);
  const onCreateCancelledRef = useRef(onCreateCancelled);
  const onDraftRestoreRef = useRef(onDraftRestore);
  const utils = trpc.useUtils();
  const { addToast } = useToast();

  const createConversation = trpc.agent.createConversation.useMutation({
    onSuccess: (created) => {
      utils.agent.listConversations.setData(undefined, (prev) => {
        if (!prev) return [created];
        if (prev.some((c) => c.id === created.id)) return prev;
        return [created, ...prev];
      });
      utils.agent.listConversations.invalidate();
    },
  });

  const mutateCreateConversation = createConversation.mutate;
  const resetCreateConversation = createConversation.reset;

  useEffect(() => {
    onChatErrorRef.current = onChatError;
  }, [onChatError]);

  useEffect(() => {
    onEntitiesDetectedRef.current = onEntitiesDetected;
  }, [onEntitiesDetected]);

  useEffect(() => {
    onTurnCompletedRef.current = onTurnCompleted;
  }, [onTurnCompleted]);

  useEffect(() => {
    onCreateCancelledRef.current = onCreateCancelled;
  }, [onCreateCancelled]);

  useEffect(() => {
    onDraftRestoreRef.current = onDraftRestore;
  }, [onDraftRestore]);

  useEffect(() => {
    settledTurnsRef.current = settledTurns;
  }, [settledTurns]);

  // Clear pendingConversationId and any stale pre-creation optimistic bubble on user navigation
  if (
    initialConversationId !== prevRoute.initialConversationId ||
    routeKey !== prevRoute.routeKey
  ) {
    setPrevRoute({ initialConversationId, routeKey });
    const navigatedToPending =
      pendingConversationId !== null && initialConversationId === pendingConversationId;
    if (pendingConversationId !== null) {
      setPendingConversationId(null);
    }
    if (!navigatedToPending && optimisticUserMessage?.conversationId === null) {
      setOptimisticUserMessage(null);
    }
    if (
      !navigatedToPending &&
      settledTurns.some((turn) => turn.conversationId !== (initialConversationId ?? null))
    ) {
      setSettledTurns((prev) =>
        prev.filter((turn) => turn.conversationId === (initialConversationId ?? null)),
      );
    }
  } else if (pendingConversationId && initialConversationId === pendingConversationId) {
    setPendingConversationId(null);
  }

  // Cancel any in-flight conversation creation when the user navigates away before it resolves
  useEffect(() => {
    const prev = prevEffectRouteRef.current;
    if (prev.initialConversationId === initialConversationId && prev.routeKey === routeKey) {
      return;
    }
    prevEffectRouteRef.current = { initialConversationId, routeKey };

    if (
      initialConversationId != null &&
      initialConversationId === lastSelectedConversationRef.current
    ) {
      lastSelectedConversationRef.current = null;
      return;
    }

    lastSelectedConversationRef.current = null;
    const cancelResult = cancelPendingConversationCreate({
      generation: generationRef.current,
      activeCreateGen: activeCreateGenRef.current,
      resetCreateConversation,
      clearPendingOptimisticMessage: () => {
        setOptimisticUserMessage((prev) => (prev && prev.conversationId === null ? null : prev));
      },
    });
    generationRef.current = cancelResult.nextGeneration;
    activeCreateGenRef.current = cancelResult.nextActiveCreateGen;
    if (cancelResult.cancelled) {
      onCreateCancelledRef.current?.();
    }
  }, [initialConversationId, routeKey, resetCreateConversation]);

  const activeConversationId = pendingConversationId ?? initialConversationId ?? null;
  const activeConversationIdRef = useRef<string | null>(activeConversationId);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  const selectConversationId = useCallback(
    (id: string | null) => {
      lastSelectedConversationRef.current = id;
      activeConversationIdRef.current = id;
      setPendingConversationId(id);
      setSettledTurns((prev) => {
        const next = prev.filter((turn) => turn.conversationId === id);
        settledTurnsRef.current = next;
        return next;
      });
      onConversationChange?.(id);
    },
    [onConversationChange],
  );

  const invalidateWorkspace = useCallback(
    (conversationId?: string | null) => {
      if (conversationId) {
        utils.agent.getMessages.invalidate({ conversationId });
      }
      utils.agent.listConversations.invalidate();
      utils.task.list.invalidate();
      utils.note.list.invalidate();
      utils.goal.list.invalidate();
    },
    [utils],
  );

  const {
    isStreaming,
    isWaitingForFirstChunk: rawWaitingForFirstChunk,
    streamingConversationId,
    streamingMessage,
    streamingTrace,
    startStream,
    cancelStream: cancelRawStream,
  } = useChatStream({
    onComplete: (conversationId, finalContent, finalTrace) => {
      invalidateWorkspace(conversationId);
      if (streamTurnIdRef.current !== activeTurnIdRef.current) {
        return;
      }
      const pendingTurn =
        pendingTurnRef.current?.conversationId === conversationId ? pendingTurnRef.current : null;
      pendingTurnRef.current = null;
      if (finalContent) {
        const nextSettled: SettledTurn = {
          conversationId,
          userContent: pendingTurn?.userContent ?? null,
          modelContent: finalContent,
          trace: finalTrace,
          baselineMessageCount: pendingTurn?.baselineMessageCount,
        };
        const updated = [
          ...settledTurnsRef.current.filter((t) => t.conversationId === conversationId),
          nextSettled,
        ];
        settledTurnsRef.current = updated;
        setSettledTurns(updated);
      }
      setOptimisticUserMessage((prev) =>
        prev && prev.conversationId === conversationId ? null : prev,
      );

      if (
        finalContent &&
        onEntitiesDetectedRef.current &&
        activeConversationIdRef.current === conversationId
      ) {
        const detected = detectEntitiesFromContent(finalContent);
        if (detected) onEntitiesDetectedRef.current(detected);
      }

      onTurnCompletedRef.current?.(conversationId);
    },
    onCancel: (conversationId) => {
      if (
        pendingTurnRef.current &&
        (conversationId === null || pendingTurnRef.current.conversationId === conversationId)
      ) {
        pendingTurnRef.current = null;
      }
      setOptimisticUserMessage((prev) =>
        prev && (conversationId === null || prev.conversationId === conversationId) ? null : prev,
      );
      invalidateWorkspace(conversationId);
    },
    onError: (_error, conversationId) => {
      const targetConvId = conversationId ?? activeConversationIdRef.current;
      invalidateWorkspace(targetConvId);
      if (streamTurnIdRef.current !== activeTurnIdRef.current) {
        return;
      }
      const failedTurn = pendingTurnRef.current;
      pendingTurnRef.current = null;
      setOptimisticUserMessage((prev) =>
        prev && prev.conversationId === targetConvId ? null : prev,
      );
      if (failedTurn?.userContent) {
        const cached = targetConvId
          ? utils.agent.getMessages.getData({ conversationId: targetConvId })
          : undefined;
        const alreadyPersisted = Boolean(
          cached &&
            isSettledUserInServer(cached, {
              conversationId: failedTurn.conversationId,
              userContent: failedTurn.userContent,
              modelContent: "",
              trace: null,
              baselineMessageCount: failedTurn.baselineMessageCount,
            }),
        );
        if (
          shouldRestoreFailedDraft({
            failedConversationId: failedTurn.conversationId,
            activeConversationId: activeConversationIdRef.current,
            alreadyPersisted,
          })
        ) {
          onDraftRestoreRef.current?.(failedTurn.userContent);
        }
      }
      addToast("Something went wrong while streaming. Please try again.", "error");
      onChatErrorRef.current?.();
    },
  });

  const streamingConversationIdRef = useRef<string | null>(streamingConversationId);
  useEffect(() => {
    streamingConversationIdRef.current = streamingConversationId;
  }, [streamingConversationId]);

  const {
    data: messages,
    isLoading: isLoadingMessages,
    error: messagesError,
    refetch: refetchMessages,
  } = trpc.agent.getMessages.useQuery(
    { conversationId: activeConversationId! },
    { enabled: !!activeConversationId },
  );

  if (
    settledTurns.length > 0 &&
    activeConversationId !== null &&
    settledTurns.some(
      (turn) =>
        turn.conversationId === activeConversationId && isSettledTurnPersisted(messages, turn),
    )
  ) {
    const remaining = settledTurns.filter(
      (turn) =>
        turn.conversationId !== activeConversationId || !isSettledTurnPersisted(messages, turn),
    );
    setSettledTurns(remaining);
  }

  const cancelStream = useCallback(() => {
    activeTurnIdRef.current += 1;
    pendingTurnRef.current = null;
    const cancelResult = cancelPendingConversationCreate({
      generation: generationRef.current,
      activeCreateGen: activeCreateGenRef.current,
      resetCreateConversation,
      clearPendingOptimisticMessage: () => {
        setOptimisticUserMessage((prev) => (prev && prev.conversationId === null ? null : prev));
      },
    });
    generationRef.current = cancelResult.nextGeneration;
    activeCreateGenRef.current = cancelResult.nextActiveCreateGen;
    cancelRawStream();
  }, [cancelRawStream, resetCreateConversation]);

  useEffect(() => {
    if (!env.DEMO_MODE) return;
    return subscribeConversationDeleted((deletedId) => {
      const affectsActiveStream =
        streamingConversationIdRef.current === deletedId ||
        pendingTurnRef.current?.conversationId === deletedId;
      if (affectsActiveStream) {
        cancelStream();
      }
      setOptimisticUserMessage((prev) => (prev && prev.conversationId === deletedId ? null : prev));
      setSettledTurns((prev) => {
        const next = prev.filter((turn) => turn.conversationId !== deletedId);
        settledTurnsRef.current = next;
        return next;
      });
    });
  }, [cancelStream]);

  const dispatchChatTurn = useCallback(
    (conversationId: string, message: string) => {
      const priorSettledTurns = settledTurnsRef.current;
      cancelStream();
      const turnId = activeTurnIdRef.current + 1;
      activeTurnIdRef.current = turnId;
      const baselineMessageCount = computeBaselineMessageCount(
        utils.agent.getMessages.getData({ conversationId }),
        conversationId,
        priorSettledTurns,
      );
      pendingTurnRef.current = { conversationId, userContent: message, baselineMessageCount };
      setOptimisticUserMessage({ conversationId, content: message });
      streamTurnIdRef.current = turnId;
      startStream({ conversationId, message });
    },
    [cancelStream, utils, startStream],
  );

  const sendMessage = useCallback(
    (message: string) => {
      const targetId = activeConversationIdRef.current;
      if (!targetId || !message.trim()) return;

      dispatchChatTurn(targetId, message.trim());
    },
    [dispatchChatTurn],
  );

  const startNewConversation = useCallback(
    (initialMessage?: string, onCreated?: (conversationId: string) => void, title?: string) => {
      cancelStream();
      generationRef.current += 1;
      const createGen = generationRef.current;
      activeCreateGenRef.current = createGen;
      const trimmedMessage = initialMessage?.trim() || null;

      if (trimmedMessage) {
        setOptimisticUserMessage({ conversationId: null, content: trimmedMessage });
      } else {
        setOptimisticUserMessage(null);
      }

      mutateCreateConversation(title ? { title } : {}, {
        onSuccess: (data) => {
          if (createGen !== generationRef.current) {
            return;
          }
          activeCreateGenRef.current = null;
          selectConversationId(data.id);
          onCreated?.(data.id);

          if (trimmedMessage) {
            dispatchChatTurn(data.id, trimmedMessage);
          }
        },
        onError: () => {
          if (createGen !== generationRef.current) {
            return;
          }
          activeCreateGenRef.current = null;
          setOptimisticUserMessage(null);
          if (trimmedMessage) {
            onDraftRestoreRef.current?.(trimmedMessage);
          }
          addToast("Failed to start a new conversation. Please try again.", "error");
          onChatErrorRef.current?.();
        },
      });
    },
    [cancelStream, mutateCreateConversation, selectConversationId, dispatchChatTurn, addToast],
  );

  const resetChatState = useCallback(() => {
    generationRef.current += 1;
    activeCreateGenRef.current = null;
    pendingTurnRef.current = null;
    settledTurnsRef.current = [];
    resetCreateConversation();
    setOptimisticUserMessage(null);
    setSettledTurns([]);
    setPendingConversationId(null);
    cancelStream();
  }, [cancelStream, resetCreateConversation]);

  // Memoize historical server messages independently of streaming chunks so
  // prior message object references stay stable during token-by-token streaming.
  const baseMessages = useMemo(() => toBaseDisplayMessages(messages), [messages]);

  const allMessages: DisplayMessage[] | undefined = useMemo(
    () =>
      mergeChatMessages({
        messages,
        baseMessages,
        activeConversationId,
        isCreating: createConversation.isPending,
        optimisticUserMessage,
        settledTurns,
        streamingConversationId,
        streamingMessage,
        streamingTrace,
      }),
    [
      messages,
      baseMessages,
      activeConversationId,
      createConversation.isPending,
      optimisticUserMessage,
      settledTurns,
      streamingConversationId,
      streamingMessage,
      streamingTrace,
    ],
  );

  const isActiveConversationSending =
    isStreaming &&
    activeConversationId !== null &&
    streamingConversationId === activeConversationId;

  const isWaitingForFirstChunk =
    rawWaitingForFirstChunk &&
    activeConversationId !== null &&
    streamingConversationId === activeConversationId;

  return {
    messages: allMessages,
    isLoadingMessages,
    messagesError,
    refetchMessages,
    activeConversationId,
    sendMessage,
    startNewConversation,
    cancelStream,
    resetChatState,
    isActiveConversationSending,
    isStreaming,
    isWaitingForFirstChunk,
    isCreating: createConversation.isPending,
  };
}
