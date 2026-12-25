import type { DemoStep } from "../config/demo-prompts";

export interface DemoPlaybackState {
  isActive: boolean;
  isPaused: boolean;
  currentStep: number;
  demoConversationId: string | null;
}

export interface DemoPlaybackHandlers {
  sendMessage: (message: string) => void;
  startNewConversation: (
    initialMessage?: string,
    onCreated?: (conversationId: string) => void,
    title?: string,
  ) => void;
  cancelStream: () => void;
  onBeforeStart?: () => void;
}

export interface DemoPlaybackOptions {
  steps: readonly DemoStep[];
  conversationTitle: string;
  finalStepSettleMs?: number;
  resumeDelayMs?: number;
}

const IDLE_STATE: DemoPlaybackState = {
  isActive: false,
  isPaused: false,
  currentStep: 0,
  demoConversationId: null,
};

/**
 * Deterministic, monotonic-runId state machine governing Auto Demo playback.
 * Every Stop, Reset, navigation away, or Restart bumps `runId`, invalidating
 * all pending timers and in-flight creation callbacks immediately.
 */
export class DemoPlaybackController {
  private state: DemoPlaybackState = IDLE_STATE;
  private runId = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitingForResponse = false;
  private activeConversationId: string | null = null;
  private activeRouteKey: string | undefined = undefined;
  private preStartConversationId: string | null = null;
  private preStartRouteKey: string | undefined = undefined;
  private hasBoundRouteSynced = false;
  private isCreating = false;
  private isStepStarting = false;
  private handlers: DemoPlaybackHandlers;
  private readonly steps: readonly DemoStep[];
  private readonly conversationTitle: string;
  private readonly finalStepSettleMs: number;
  private readonly resumeDelayMs: number;
  private readonly listeners = new Set<() => void>();

  constructor(handlers: DemoPlaybackHandlers, options: DemoPlaybackOptions) {
    this.handlers = handlers;
    this.steps = options.steps;
    this.conversationTitle = options.conversationTitle;
    this.finalStepSettleMs = options.finalStepSettleMs ?? 1600;
    this.resumeDelayMs = options.resumeDelayMs ?? 450;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): DemoPlaybackState => this.state;

  private emit(next: DemoPlaybackState): void {
    if (
      next.isActive === this.state.isActive &&
      next.isPaused === this.state.isPaused &&
      next.currentStep === this.state.currentStep &&
      next.demoConversationId === this.state.demoConversationId
    ) {
      return;
    }
    this.state = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  syncContext(params: {
    handlers: DemoPlaybackHandlers;
    activeConversationId: string | null;
    routeKey?: string;
    isCreating: boolean;
    isStepStarting?: boolean;
  }): void {
    this.handlers = params.handlers;
    this.isCreating = params.isCreating;
    this.isStepStarting = params.isStepStarting ?? false;

    if (!this.state.isActive) {
      this.activeConversationId = params.activeConversationId;
      this.activeRouteKey = params.routeKey;
      return;
    }

    const boundId = this.state.demoConversationId;

    if (boundId === null) {
      // Halt on any navigation (including same-ID routeKey navigation such as New chat from /chat)
      // while createConversation is still in flight.
      const routeChanged =
        params.activeConversationId !== this.preStartConversationId ||
        (this.preStartRouteKey !== undefined && params.routeKey !== this.preStartRouteKey);
      this.activeConversationId = params.activeConversationId;
      this.activeRouteKey = params.routeKey;
      if (routeChanged) {
        this.haltRun(true);
      }
      return;
    }

    this.activeRouteKey = params.routeKey;

    if (params.activeConversationId === boundId) {
      this.hasBoundRouteSynced = true;
      this.activeConversationId = boundId;
      return;
    }

    // Ignore a stale pre-navigation render before React flushes the pending conversation state,
    // but halt immediately if a new same-ID routeKey navigation occurred in that window.
    const isSamePreStartRoute =
      this.preStartRouteKey === undefined || params.routeKey === this.preStartRouteKey;
    if (
      !this.hasBoundRouteSynced &&
      params.activeConversationId === this.preStartConversationId &&
      isSamePreStartRoute
    ) {
      return;
    }

    // User navigated away from the demo conversation
    this.activeConversationId = params.activeConversationId;
    this.haltRun(true);
  }

  private haltRun(shouldCancelStream: boolean): void {
    this.runId += 1;
    this.clearTimer();
    this.waitingForResponse = false;
    this.preStartConversationId = null;
    this.preStartRouteKey = undefined;
    this.hasBoundRouteSynced = false;
    if (shouldCancelStream) {
      this.handlers.cancelStream();
    }
    this.emit(IDLE_STATE);
  }

  private sendStep(stepIndex: number, runId: number): void {
    const step = this.steps[stepIndex];
    const boundId = this.state.demoConversationId;
    if (
      !step ||
      this.runId !== runId ||
      !this.state.isActive ||
      !boundId ||
      this.activeConversationId !== boundId
    ) {
      return;
    }
    this.waitingForResponse = true;
    this.handlers.sendMessage(step.prompt);
  }

  private scheduleAdvance(fromStep: number, delayMs: number, runId: number): void {
    this.clearTimer();
    const nextStep = fromStep + 1;

    if (nextStep >= this.steps.length) {
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.runId !== runId || !this.state.isActive) return;
        this.haltRun(false);
      }, this.finalStepSettleMs);
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      const boundId = this.state.demoConversationId;
      if (
        this.runId !== runId ||
        !this.state.isActive ||
        this.state.isPaused ||
        !boundId ||
        this.activeConversationId !== boundId
      ) {
        return;
      }
      this.emit({ ...this.state, currentStep: nextStep });
      this.sendStep(nextStep, runId);
    }, delayMs);
  }

  start = (): void => {
    this.runId += 1;
    const runId = this.runId;

    this.clearTimer();
    this.handlers.cancelStream();
    this.handlers.onBeforeStart?.();

    this.preStartConversationId = this.activeConversationId;
    this.preStartRouteKey = this.activeRouteKey;
    this.hasBoundRouteSynced = false;
    this.waitingForResponse = true;

    this.emit({
      isActive: true,
      isPaused: false,
      currentStep: 0,
      demoConversationId: null,
    });

    const firstStep = this.steps[0];
    if (!firstStep) {
      this.haltRun(false);
      return;
    }

    this.handlers.startNewConversation(
      firstStep.prompt,
      (createdId) => {
        if (this.runId !== runId || !this.state.isActive) {
          return;
        }
        this.activeConversationId = createdId;
        this.emit({ ...this.state, demoConversationId: createdId });
      },
      this.conversationTitle,
    );
  };

  stop = (): void => {
    this.haltRun(true);
  };

  pause = (): void => {
    if (!this.state.isActive || this.state.isPaused) return;
    this.clearTimer();
    this.emit({ ...this.state, isPaused: true });
  };

  resume = (): void => {
    if (!this.state.isActive || !this.state.isPaused) return;
    this.emit({ ...this.state, isPaused: false });
    if (!this.waitingForResponse) {
      this.scheduleAdvance(this.state.currentStep, this.resumeDelayMs, this.runId);
    }
  };

  skipToNext = (): void => {
    const runId = this.runId;
    if (
      !this.state.isActive ||
      this.isCreating ||
      this.isStepStarting ||
      !this.state.demoConversationId
    ) {
      return;
    }

    this.clearTimer();
    this.waitingForResponse = false;
    this.handlers.cancelStream();

    const nextStep = this.state.currentStep + 1;
    if (nextStep >= this.steps.length) {
      this.haltRun(false);
      return;
    }

    this.emit({ ...this.state, isPaused: false, currentStep: nextStep });
    this.sendStep(nextStep, runId);
  };

  onTurnCompleted = (conversationId: string): void => {
    const runId = this.runId;
    if (!this.state.isActive || !this.waitingForResponse) return;
    if (!this.state.demoConversationId || conversationId !== this.state.demoConversationId) {
      return;
    }

    this.waitingForResponse = false;

    if (this.state.isPaused) return;

    const step = this.steps[this.state.currentStep];
    this.scheduleAdvance(this.state.currentStep, step?.delayAfterResponse ?? 4500, runId);
  };

  dispose(): void {
    this.runId += 1;
    this.clearTimer();
    this.waitingForResponse = false;
    this.preStartConversationId = null;
    this.preStartRouteKey = undefined;
    this.hasBoundRouteSynced = false;
    if (this.state.isActive) {
      this.handlers.cancelStream();
    }
  }
}
