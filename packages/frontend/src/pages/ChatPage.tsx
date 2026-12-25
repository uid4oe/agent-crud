import { MessageSquare } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ChatInput, type RestoredDraft } from "../components/chat/ChatInput";
import { resolveChatFallbackFocus } from "../components/chat/chat-focus";
import { DemoController, DemoTriggerButton } from "../components/chat/DemoController";
import { DemoIntroModal } from "../components/chat/DemoIntroModal";
import { markDemoIntroSeen, shouldShowDemoIntro } from "../components/chat/demo-intro";
import { EntityPanelProvider, useEntityPanel } from "../components/chat/EntityPanelContext";
import {
  loadMessageListModule,
  loadWorkspacePanelHost,
  preloadMessageList,
  preloadWorkspacePanel,
} from "../components/chat/lazy-chat-modules";
import { WelcomeScreen } from "../components/chat/WelcomeScreen";
import { PageError } from "../components/feedback/PageError";
import { Button } from "../components/ui/button";
import { env, ROUTES, WORKSPACE_LIST_LIMIT } from "../config";
import { preloadDemoAgentEngine } from "../demo/agent-engine/loader";
import { prepareDemoStoreForAutoDemo, subscribeDemoStoreReset } from "../demo/demo-store";
import {
  type DisplayMessage,
  detectEntitiesFromContent,
  useChat,
  useCreateNewShortcut,
  useDemoMode,
  useDocumentTitle,
  useIsMobile,
} from "../hooks";
import { executeStopDemo } from "../hooks/chat-messages";
import { hasOpenModalOverlay } from "../lib/overlay";
import { trpc } from "../lib/trpc";
import { withPreservedDemoParam } from "../lib/url-state";
import { cn } from "../lib/utils";

const LazyWorkspacePanelHost = lazy(loadWorkspacePanelHost);
const LazyMessageList = lazy(() =>
  loadMessageListModule().then((m) => ({ default: m.MessageList })),
);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function MessagesLoadingSkeleton() {
  return (
    <div className="space-y-4 py-8" role="status" aria-label="Loading conversation messages">
      <span className="sr-only">Loading messages…</span>
      <div className="h-10 w-2/3 ml-auto rounded-3xl bg-surface animate-pulse" />
      <div className="h-24 w-5/6 rounded-2xl bg-surface/70 animate-pulse" />
      <div className="h-16 w-3/4 rounded-2xl bg-surface/50 animate-pulse" />
    </div>
  );
}

function DesktopPanelFallback() {
  return (
    <aside
      aria-label="Workspace panel"
      className="h-full bg-white border-l border-gray-100 flex flex-col overflow-hidden w-full md:w-[54%] lg:w-[62%] xl:w-[65%] min-w-0 lg:min-w-[440px] p-4"
    >
      <div role="status" className="space-y-3">
        <span className="sr-only">Loading workspace panel…</span>
        <div className="h-9 w-56 rounded-full bg-surface animate-pulse" />
        <div className="h-24 rounded-2xl bg-surface/70 animate-pulse" />
        <div className="h-24 rounded-2xl bg-surface/50 animate-pulse" />
      </div>
    </aside>
  );
}

function ChatPageInner() {
  useDocumentTitle("Chat");

  const { conversationId } = useParams<{ conversationId?: string }>();
  const isInvalidConversationId = Boolean(conversationId && !UUID_PATTERN.test(conversationId));
  const validConversationId = isInvalidConversationId ? undefined : conversationId;
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isMobileRef = useRef(isMobile);
  const prevIsMobileRef = useRef(isMobile);
  const demoActiveRef = useRef(false);
  const stopDemoRef = useRef<() => void>(() => {});
  const notifyDemoTurnCompletedRef = useRef<(conversationId: string) => void>(() => {});
  const messagesRef = useRef<DisplayMessage[] | undefined>(undefined);
  const draftRestoreIdRef = useRef(0);
  const stopFocusRafRef = useRef<number | null>(null);
  const [restoredDraft, setRestoredDraft] = useState<RestoredDraft | null>(null);
  const utils = trpc.useUtils();

  useEffect(() => {
    return () => {
      if (stopFocusRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(stopFocusRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  const preloadChatExperience = useCallback(() => {
    preloadMessageList();
    preloadWorkspacePanel();
    if (env.DEMO_MODE) {
      preloadDemoAgentEngine();
    }
  }, []);

  // Warm workspace domain queries matching useTasks/useNotes/useGoals default limit
  useEffect(() => {
    void utils.task.list.prefetch({ limit: WORKSPACE_LIST_LIMIT });
    void utils.note.list.prefetch({ limit: WORKSPACE_LIST_LIMIT });
    void utils.goal.list.prefetch({ limit: WORKSPACE_LIST_LIMIT });
  }, [utils]);

  const {
    data: conversations,
    isLoading: isLoadingConversations,
    error: conversationsError,
  } = trpc.agent.listConversations.useQuery();

  const {
    isOpen: isPanelOpen,
    openPanel,
    closePanel,
    highlightEntity,
    clearHighlight,
    clearFilter,
  } = useEntityPanel();

  const handleConversationChange = useCallback(
    (id: string | null) => {
      if (id) {
        navigate(withPreservedDemoParam(`${ROUTES.CHAT}/${id}`, location.search));
      } else {
        closePanel();
        navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
      }
    },
    [navigate, closePanel, location.search],
  );

  const {
    messages,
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
    isCreating,
  } = useChat({
    initialConversationId: validConversationId,
    routeKey: location.key,
    onConversationChange: handleConversationChange,
    onTurnCompleted: (completedConversationId) => {
      notifyDemoTurnCompletedRef.current(completedConversationId);
    },
    onChatError: () => {
      stopDemoRef.current();
    },
    onCreateCancelled: () => {
      stopDemoRef.current();
    },
    onDraftRestore: (draft) => {
      if (demoActiveRef.current) return;
      draftRestoreIdRef.current += 1;
      setRestoredDraft({ text: draft, id: draftRestoreIdRef.current });
    },
    onEntitiesDetected: (detected) => {
      // Keep mobile focused on the conversation until the user opens Workspace or taps an entity chip
      if (isMobileRef.current) return;
      clearFilter();
      openPanel(detected.primaryDomain);
      const primaryIds = detected.entityIdsByDomain[detected.primaryDomain];
      if (primaryIds && primaryIds.length > 0) {
        highlightEntity(primaryIds[0]);
      }
    },
  });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const handleStartNewChat = useCallback(() => {
    stopDemoRef.current();
    resetChatState();
    closePanel();
    navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
  }, [resetChatState, closePanel, navigate, location.search]);

  const handleSend = useCallback(
    (message: string) => {
      clearFilter();
      sendMessage(message);
    },
    [sendMessage, clearFilter],
  );

  const handleBeforeDemoStart = useCallback(() => {
    clearFilter();
    clearHighlight();
    if (env.DEMO_MODE) {
      prepareDemoStoreForAutoDemo();
      utils.agent.listConversations.invalidate();
      utils.task.list.invalidate();
      utils.note.list.invalidate();
      utils.goal.list.invalidate();
    }
  }, [clearFilter, clearHighlight, utils]);

  const demo = useDemoMode({
    sendMessage: handleSend,
    startNewConversation,
    cancelStream,
    onBeforeStart: handleBeforeDemoStart,
    isCreating,
    isStepStarting: isWaitingForFirstChunk,
    activeConversationId,
    routeKey: location.key,
  });

  const { start: startDemo, stop: stopDemo, notifyTurnCompleted } = demo;
  const [introDismissed, setIntroDismissed] = useState(false);
  const introOpen = !introDismissed && !conversationId && shouldShowDemoIntro();

  const handleCreateNewShortcut = useCallback(() => {
    if (demo.isActive || isActiveConversationSending || isCreating) return;
    handleStartNewChat();
  }, [demo.isActive, isActiveConversationSending, isCreating, handleStartNewChat]);

  useCreateNewShortcut(handleCreateNewShortcut);

  const resolveDemoIntroFallbackFocus = useCallback((): HTMLElement | null => {
    return resolveChatFallbackFocus();
  }, []);

  useEffect(() => {
    const wasActive = demoActiveRef.current;
    demoActiveRef.current = demo.isActive;

    if (demo.isActive) {
      if (stopFocusRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(stopFocusRafRef.current);
        stopFocusRafRef.current = null;
      }
      return;
    }

    if (!wasActive || typeof document === "undefined") {
      return;
    }

    const restoreFocus = () => {
      stopFocusRafRef.current = null;
      if (hasOpenModalOverlay()) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) {
        return;
      }
      const target =
        document.querySelector<HTMLElement>("[data-demo-trigger]:not([disabled])") ??
        resolveChatFallbackFocus();
      target?.focus();
    };

    if (typeof requestAnimationFrame === "function") {
      if (stopFocusRafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(stopFocusRafRef.current);
      }
      stopFocusRafRef.current = requestAnimationFrame(restoreFocus);
    } else {
      restoreFocus();
    }
  }, [demo.isActive]);

  useEffect(() => {
    stopDemoRef.current = stopDemo;
  }, [stopDemo]);

  useEffect(() => {
    notifyDemoTurnCompletedRef.current = notifyTurnCompleted;
  }, [notifyTurnCompleted]);

  useEffect(() => {
    if (conversationId) {
      markDemoIntroSeen();
    }
  }, [conversationId]);

  useEffect(() => {
    if (!activeConversationId) return;
    preloadChatExperience();
  }, [activeConversationId, preloadChatExperience]);

  useEffect(() => {
    if (!introOpen) return;
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(preloadChatExperience, { timeout: 500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = setTimeout(preloadChatExperience, 200);
    return () => clearTimeout(timer);
  }, [introOpen, preloadChatExperience]);

  const handleStartDemo = useCallback(() => {
    preloadChatExperience();
    markDemoIntroSeen();
    setIntroDismissed(true);
    startDemo();
  }, [preloadChatExperience, startDemo]);

  const handleDismissIntro = useCallback(() => {
    markDemoIntroSeen();
    setIntroDismissed(true);
  }, []);

  const handleStopDemo = useCallback(() => {
    executeStopDemo({
      messages: messagesRef.current,
      stopDemo,
      resetChatState,
      clearFilter,
      clearHighlight,
      closePanel,
      navigateToChatHome: () => {
        if (location.pathname !== ROUTES.CHAT) {
          navigate(withPreservedDemoParam(ROUTES.CHAT, location.search));
        }
      },
    });
  }, [
    stopDemo,
    resetChatState,
    clearFilter,
    clearHighlight,
    closePanel,
    navigate,
    location.pathname,
    location.search,
  ]);

  // Allow Escape to cancel manual streaming when no modal overlay or Kanban drag is active
  useEffect(() => {
    if (demo.isActive || !isActiveConversationSending || !isStreaming) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        hasOpenModalOverlay() ||
        document.body?.dataset?.kanbanDragging === "true"
      ) {
        return;
      }
      e.preventDefault();
      cancelStream();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [demo.isActive, isActiveConversationSending, isStreaming, cancelStream]);

  // Close desktop workspace panel when resizing into mobile so the drawer does not hijack the viewport
  useEffect(() => {
    const wasDesktop = !prevIsMobileRef.current;
    prevIsMobileRef.current = isMobile;
    if (wasDesktop && isMobile && isPanelOpen) {
      closePanel();
    }
  }, [isMobile, isPanelOpen, closePanel]);

  // Track which conversation has already synced its panel domain
  const syncedConversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    syncedConversationIdRef.current = null;
    clearFilter();
    clearHighlight();
    if (!conversationId) {
      closePanel();
    }
  }, [conversationId, clearFilter, clearHighlight, closePanel]);

  // Cancel any in-flight stream and reset chat state when the demo workspace is reset
  useEffect(() => {
    if (!env.DEMO_MODE) return;
    return subscribeDemoStoreReset(() => {
      resetChatState();
      syncedConversationIdRef.current = null;
    });
  }, [resetChatState]);

  // On load / conversation switch / mobile->desktop resize: open desktop panel to last completed turn's domain
  useEffect(() => {
    if (!validConversationId || isLoadingMessages || messages === undefined) return;
    if (isMobile) return;
    if (syncedConversationIdRef.current === validConversationId) return;

    syncedConversationIdRef.current = validConversationId;

    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role === "model" && msg.content && !msg.isStreaming) {
        const detected = detectEntitiesFromContent(msg.content);
        if (detected) {
          clearFilter();
          openPanel(detected.primaryDomain);
        } else if (isPanelOpen) {
          clearFilter();
        }
        return;
      }
    }

    if (isPanelOpen) {
      clearFilter();
    }
  }, [
    validConversationId,
    isLoadingMessages,
    messages,
    isMobile,
    isPanelOpen,
    openPanel,
    clearFilter,
  ]);

  const conversationExists =
    !activeConversationId ||
    !conversations ||
    conversations.some((conv) => conv.id === activeConversationId);

  const isConversationNotFound = Boolean(
    (isInvalidConversationId && !activeConversationId) ||
      (activeConversationId &&
        !isLoadingConversations &&
        !conversationsError &&
        conversations !== undefined &&
        !conversationExists &&
        !isLoadingMessages &&
        !messagesError &&
        (!messages || messages.length === 0) &&
        !isActiveConversationSending &&
        !isCreating),
  );

  useEffect(() => {
    if (isConversationNotFound && isPanelOpen) {
      closePanel();
    }
  }, [isConversationNotFound, isPanelOpen, closePanel]);

  const handleStartConversation = useCallback(
    (initialMessage?: string) => {
      preloadChatExperience();
      startNewConversation(initialMessage);
    },
    [preloadChatExperience, startNewConversation],
  );

  const activeBusy = isActiveConversationSending || isCreating;
  const handleInputSend = activeConversationId ? handleSend : handleStartConversation;

  return (
    <div
      data-demo-active={demo.isActive ? "true" : undefined}
      className="flex h-full w-full bg-white relative"
    >
      {/* Chat column */}
      <div className="flex-1 flex flex-col min-w-0 h-full bg-white">
        <div className="h-14 md:h-11 flex items-center justify-end pl-16 pr-3 md:px-4 lg:px-6 shrink-0 bg-white">
          {!demo.isActive && (
            <DemoTriggerButton
              disabled={isCreating}
              onStart={handleStartDemo}
              onPreload={preloadChatExperience}
            />
          )}
        </div>

        <div data-chat-scroll="true" className="flex-1 overflow-y-auto w-full flex flex-col">
          {activeConversationId || isInvalidConversationId ? (
            <div
              className={cn(
                "mx-auto w-full px-4 md:px-6",
                demo.isActive ? "pt-2 md:pt-3 pb-36 lg:pb-6" : "pt-2 md:pt-3 pb-4",
                isPanelOpen && !isMobile ? "max-w-xl" : "max-w-3xl",
              )}
            >
              <h1 className="sr-only">Chat conversation</h1>
              {messagesError ? (
                <PageError
                  resourceName="conversation"
                  message={messagesError.message}
                  onRetry={() => {
                    void refetchMessages();
                  }}
                />
              ) : isConversationNotFound ? (
                <div className="flex flex-col items-center justify-center text-center py-20 px-4">
                  <div className="h-12 w-12 rounded-2xl bg-surface flex items-center justify-center text-gray-500 mb-4">
                    <MessageSquare className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="text-base font-semibold text-ink mb-1">Conversation not found</h2>
                  <p className="text-sm text-gray-500 max-w-sm mb-5">
                    This conversation may have been deleted or no longer exists.
                  </p>
                  <Button type="button" size="sm" onClick={handleStartNewChat}>
                    Start new chat
                  </Button>
                </div>
              ) : isLoadingMessages && !messages?.length ? (
                <MessagesLoadingSkeleton />
              ) : (
                <Suspense fallback={<MessagesLoadingSkeleton />}>
                  <LazyMessageList
                    messages={messages}
                    isSending={isActiveConversationSending}
                    conversationId={activeConversationId}
                  />
                </Suspense>
              )}
            </div>
          ) : (
            <WelcomeScreen
              onNewChat={handleStartConversation}
              isCreating={isCreating}
              onPreload={preloadChatExperience}
            />
          )}
        </div>

        {/* Chat Input Area */}
        <div
          className={cn(
            "shrink-0 w-full",
            demo.isActive && "hidden lg:block",
            demo.isActive && !isPanelOpen && "lg:pr-[312px]",
          )}
        >
          <div
            className={cn(
              "px-4 md:px-6 pb-3 pt-2 mx-auto w-full",
              isPanelOpen && !isMobile ? "max-w-xl" : "max-w-3xl",
            )}
          >
            <ChatInput
              onSend={handleInputSend}
              disabled={
                activeBusy || demo.isActive || Boolean(messagesError) || isConversationNotFound
              }
              isBusy={activeBusy}
              isStreaming={isActiveConversationSending && isStreaming && !demo.isActive}
              onStop={cancelStream}
              onFocus={preloadChatExperience}
              autoFocus={!introOpen && !isMobile}
              restoredDraft={restoredDraft}
            />
          </div>
        </div>
      </div>

      {/* Workspace Panel — single shared lazy chunk containing all 3 domain views */}
      {isPanelOpen && (
        <Suspense fallback={isMobile ? null : <DesktopPanelFallback />}>
          <LazyWorkspacePanelHost isMobile={isMobile} />
        </Suspense>
      )}

      {/* First-visit Demo intro modal with auto-start countdown */}
      <DemoIntroModal
        open={introOpen}
        onStartDemo={handleStartDemo}
        onDismiss={handleDismissIntro}
        fallbackFocus={resolveDemoIntroFallbackFocus}
      />

      {/* Floating bottom-right Auto Demo playback overlay */}
      <DemoController
        isActive={demo.isActive}
        isPaused={demo.isPaused}
        currentStep={demo.currentStep}
        totalSteps={demo.totalSteps}
        currentPrompt={demo.currentPrompt}
        disableSkip={!demo.canSkip}
        onStop={handleStopDemo}
        onPause={demo.pause}
        onResume={demo.resume}
        onSkip={demo.skipToNext}
      />
    </div>
  );
}

export function ChatPage() {
  return (
    <EntityPanelProvider>
      <ChatPageInner />
    </EntityPanelProvider>
  );
}
