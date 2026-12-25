import { useEffect, useState, useSyncExternalStore } from "react";
import { env } from "../config";
import { AUTO_DEMO_CONVERSATION_TITLE, DEMO_STEPS } from "../config/demo-prompts";
import { subscribeConversationDeleted, subscribeDemoStoreReset } from "../demo/demo-store";
import { DemoPlaybackController } from "./demo-playback";

interface UseDemoModeOptions {
  sendMessage: (message: string) => void;
  startNewConversation: (
    initialMessage?: string,
    onCreated?: (conversationId: string) => void,
    title?: string,
  ) => void;
  cancelStream: () => void;
  onBeforeStart?: () => void;
  isCreating: boolean;
  isStepStarting?: boolean;
  activeConversationId: string | null;
  routeKey?: string;
}

const TOTAL_STEPS = DEMO_STEPS.length;

export function useDemoMode({
  sendMessage,
  startNewConversation,
  cancelStream,
  onBeforeStart,
  isCreating,
  isStepStarting = false,
  activeConversationId,
  routeKey,
}: UseDemoModeOptions) {
  const [controller] = useState(
    () =>
      new DemoPlaybackController(
        {
          sendMessage,
          startNewConversation,
          cancelStream,
          onBeforeStart,
        },
        {
          steps: DEMO_STEPS,
          conversationTitle: AUTO_DEMO_CONVERSATION_TITLE,
        },
      ),
  );

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  useEffect(() => {
    controller.syncContext({
      handlers: {
        sendMessage,
        startNewConversation,
        cancelStream,
        onBeforeStart,
      },
      activeConversationId,
      routeKey,
      isCreating,
      isStepStarting,
    });
  }, [
    controller,
    sendMessage,
    startNewConversation,
    cancelStream,
    onBeforeStart,
    activeConversationId,
    routeKey,
    isCreating,
    isStepStarting,
  ]);

  useEffect(() => {
    if (!env.DEMO_MODE) return;
    const unsubscribeReset = subscribeDemoStoreReset(() => {
      controller.stop();
    });
    const unsubscribeDeleted = subscribeConversationDeleted((deletedId) => {
      if (deletedId === controller.getSnapshot().demoConversationId) {
        controller.stop();
      }
    });
    return () => {
      unsubscribeReset();
      unsubscribeDeleted();
    };
  }, [controller]);

  useEffect(() => {
    return () => {
      controller.dispose();
    };
  }, [controller]);

  return {
    isActive: snapshot.isActive,
    isPaused: snapshot.isPaused,
    currentStep: snapshot.currentStep,
    totalSteps: TOTAL_STEPS,
    currentPrompt: snapshot.isActive ? DEMO_STEPS[snapshot.currentStep] : null,
    canSkip:
      snapshot.isActive && !isCreating && !isStepStarting && snapshot.demoConversationId !== null,
    start: controller.start,
    stop: controller.stop,
    pause: controller.pause,
    resume: controller.resume,
    skipToNext: controller.skipToNext,
    notifyTurnCompleted: controller.onTurnCompleted,
  };
}
