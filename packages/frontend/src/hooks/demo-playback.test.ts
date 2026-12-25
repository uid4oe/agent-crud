import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DemoStep } from "../config/demo-prompts";
import { DemoPlaybackController } from "./demo-playback";

const STEPS: DemoStep[] = [
  { label: "Step 1", prompt: "Prompt 1", delayAfterResponse: 1000 },
  { label: "Step 2", prompt: "Prompt 2", delayAfterResponse: 1000 },
  { label: "Step 3", prompt: "Prompt 3", delayAfterResponse: 1000 },
];

describe("DemoPlaybackController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("advances cleanly through all steps and stops automatically after final settle delay", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const onBeforeStart = vi.fn();
    const startNewConversation = vi.fn(
      (_prompt?: string, onCreated?: (id: string) => void, _title?: string) => {
        onCreated?.("conv-demo");
      },
    );

    const ctrl = new DemoPlaybackController(
      { sendMessage, startNewConversation, cancelStream, onBeforeStart },
      { steps: STEPS, conversationTitle: "Demo", finalStepSettleMs: 500 },
    );

    ctrl.start();
    expect(onBeforeStart).toHaveBeenCalledTimes(1);
    expect(startNewConversation).toHaveBeenCalledWith("Prompt 1", expect.any(Function), "Demo");
    expect(ctrl.getSnapshot()).toEqual({
      isActive: true,
      isPaused: false,
      currentStep: 0,
      demoConversationId: "conv-demo",
    });

    // Complete step 1 -> schedules step 2 after 1000ms
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(999);
    expect(sendMessage).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 2");
    expect(ctrl.getSnapshot().currentStep).toBe(1);

    // Complete step 2 -> advances to step 3
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(1000);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 3");
    expect(ctrl.getSnapshot().currentStep).toBe(2);

    // Complete step 3 -> settles and stops cleanly
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(500);
    expect(ctrl.getSnapshot().isActive).toBe(false);
    expect(ctrl.getSnapshot().currentStep).toBe(0);
  });

  it("ignores stale conversation creation callbacks after Stop or rapid Restart", () => {
    const callbacks: Array<(id: string) => void> = [];
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      if (onCreated) callbacks.push(onCreated);
    });

    const ctrl = new DemoPlaybackController(
      { sendMessage, startNewConversation, cancelStream },
      { steps: STEPS, conversationTitle: "Demo" },
    );

    ctrl.start();
    ctrl.stop();
    // Late callback from stopped run 1 must be ignored
    callbacks[0]("stale-conv-1");
    expect(ctrl.getSnapshot().isActive).toBe(false);
    expect(ctrl.getSnapshot().demoConversationId).toBeNull();

    // Rapid restart: run 2 starts, then run 3 supersedes it before run 2 resolves
    ctrl.start();
    ctrl.start();
    callbacks[1]("stale-conv-2");
    expect(ctrl.getSnapshot().demoConversationId).toBeNull();
    callbacks[2]("fresh-conv-3");
    expect(ctrl.getSnapshot().demoConversationId).toBe("fresh-conv-3");
  });

  it("handles Pause, Resume, Skip, and Stop mid-stream with zero leaked timers or delayed steps", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const ctrl = new DemoPlaybackController(
      { sendMessage, startNewConversation, cancelStream },
      { steps: STEPS, conversationTitle: "Demo", resumeDelayMs: 300 },
    );

    ctrl.start();
    // Pause while step 1 is still streaming
    ctrl.pause();
    expect(ctrl.getSnapshot().isPaused).toBe(true);

    // Step 1 finishes while paused -> must NOT schedule step 2
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(5000);
    expect(sendMessage).not.toHaveBeenCalled();

    // Resume -> schedules step 2 after resumeDelayMs
    ctrl.resume();
    expect(ctrl.getSnapshot().isPaused).toBe(false);
    vi.advanceTimersByTime(300);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 2");

    // Skip mid-stream during step 2 -> cancels stream and sends step 3 immediately
    const cancelCallsBeforeSkip = cancelStream.mock.calls.length;
    ctrl.skipToNext();
    expect(cancelStream.mock.calls.length).toBe(cancelCallsBeforeSkip + 1);
    expect(ctrl.getSnapshot().currentStep).toBe(2);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 3");

    // Stop mid-stream during step 3 -> cancels stream and ignores any late turn completions
    ctrl.stop();
    expect(ctrl.getSnapshot().isActive).toBe(false);
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(10_000);
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it("halts immediately and cancels stream when user navigates to a different conversation", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.start();
    ctrl.onTurnCompleted("conv-demo");
    // User navigates to another conversation during the 1000ms countdown
    const cancelsBeforeNav = cancelStream.mock.calls.length;
    ctrl.syncContext({
      handlers,
      activeConversationId: "other-conv",
      isCreating: false,
    });

    expect(ctrl.getSnapshot().isActive).toBe(false);
    expect(cancelStream.mock.calls.length).toBe(cancelsBeforeNav + 1);

    // Countdown must NOT fire after navigation
    vi.advanceTimersByTime(5000);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("survives a stale pre-navigation syncContext render immediately after onCreated, then halts if user navigates away", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    // User started from an existing conversation ("conv-prior")
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      isCreating: false,
    });

    ctrl.start();
    expect(ctrl.getSnapshot().isActive).toBe(true);
    expect(ctrl.getSnapshot().demoConversationId).toBe("conv-demo");

    // Simulate React SyncLane flush running syncContext with stale pre-start conversationId
    const cancelsBeforeStale = cancelStream.mock.calls.length;
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      isCreating: false,
    });
    expect(ctrl.getSnapshot().isActive).toBe(true);
    expect(cancelStream.mock.calls.length).toBe(cancelsBeforeStale);

    // Next DefaultLane render syncs activeConversationId to "conv-demo"
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-demo",
      isCreating: false,
    });
    expect(ctrl.getSnapshot().isActive).toBe(true);

    // Step 1 finishes and advances to Step 2
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(1000);
    expect(sendMessage).toHaveBeenCalledWith("Prompt 2");

    // Now navigating back to "conv-prior" MUST halt immediately
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      isCreating: false,
    });
    expect(ctrl.getSnapshot().isActive).toBe(false);
  });

  it("halts immediately when user navigates to another conversation while createConversation is still in flight", () => {
    const callbacks: Array<(id: string) => void> = [];
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      if (onCreated) callbacks.push(onCreated);
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.syncContext({
      handlers,
      activeConversationId: null,
      isCreating: false,
    });

    ctrl.start();
    expect(ctrl.getSnapshot().isActive).toBe(true);
    expect(ctrl.getSnapshot().demoConversationId).toBeNull();

    // User clicks another conversation before createConversation resolves
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-other",
      isCreating: true,
    });
    expect(ctrl.getSnapshot().isActive).toBe(false);

    // Late resolution of createConversation must be ignored
    expect(callbacks).toHaveLength(1);
    callbacks[0]("conv-demo-late");
    expect(ctrl.getSnapshot().isActive).toBe(false);
    expect(ctrl.getSnapshot().demoConversationId).toBeNull();
  });

  it("halts immediately on same-ID routeKey navigation while createConversation is in flight", () => {
    const callbacks: Array<(id: string) => void> = [];
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      if (onCreated) callbacks.push(onCreated);
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.syncContext({
      handlers,
      activeConversationId: null,
      routeKey: "k1",
      isCreating: false,
    });

    ctrl.start();
    expect(ctrl.getSnapshot().isActive).toBe(true);

    // User clicks "New chat" while on /chat (same activeConversationId=null, new routeKey="k2")
    ctrl.syncContext({
      handlers,
      activeConversationId: null,
      routeKey: "k2",
      isCreating: true,
    });
    expect(ctrl.getSnapshot().isActive).toBe(false);

    // Subsequent user chat navigation must NOT trigger a stray cancelStream
    const cancelsAfterHalt = cancelStream.mock.calls.length;
    ctrl.syncContext({
      handlers,
      activeConversationId: "user-chat-1",
      routeKey: "k3",
      isCreating: false,
    });
    expect(cancelStream.mock.calls.length).toBe(cancelsAfterHalt);

    // Late resolution from aborted demo run stays ignored
    callbacks[0]("conv-demo-late");
    expect(ctrl.getSnapshot().isActive).toBe(false);
  });

  it("halts on same-ID routeKey navigation even after onCreated before route sync completes", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      routeKey: "k1",
      isCreating: false,
    });

    ctrl.start();
    expect(ctrl.getSnapshot().demoConversationId).toBe("conv-demo");

    // Stale pre-navigation SyncLane render with same routeKey="k1" stays active
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      routeKey: "k1",
      isCreating: false,
    });
    expect(ctrl.getSnapshot().isActive).toBe(true);

    // Same-ID navigation (re-clicking conv-prior -> new routeKey="k2") before sync MUST halt
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-prior",
      routeKey: "k2",
      isCreating: false,
    });
    expect(ctrl.getSnapshot().isActive).toBe(false);

    // Late step-1 completion must NOT dispatch step 2 into conv-prior
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(5000);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("advances cleanly on Skip immediately after synchronous turn completion without double-skipping", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const ctrl = new DemoPlaybackController(
      { sendMessage, startNewConversation, cancelStream },
      { steps: STEPS, conversationTitle: "Demo" },
    );

    ctrl.start();
    // Step 1 finishes synchronously; countdown to Step 2 is scheduled
    ctrl.onTurnCompleted("conv-demo");
    // User clicks Skip immediately -> clears Step 1 countdown and dispatches Step 2
    ctrl.skipToNext();
    expect(ctrl.getSnapshot().currentStep).toBe(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 2");

    // Waiting through Step 1's original delay must NOT dispatch Step 3 early
    vi.advanceTimersByTime(5000);
    expect(ctrl.getSnapshot().currentStep).toBe(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);

    // Only when Step 2 completes does Step 3 get scheduled
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(1000);
    expect(ctrl.getSnapshot().currentStep).toBe(2);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 3");
  });

  it("resumes cleanly without stalling when turn completes while paused before next syncContext", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
      resumeDelayMs: 250,
    });

    ctrl.start();
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-demo",
      isCreating: false,
    });

    // Pause mid-turn, turn finishes while paused, resume immediately before any React effect flushes
    ctrl.pause();
    ctrl.onTurnCompleted("conv-demo");
    ctrl.resume();

    vi.advanceTimersByTime(250);
    expect(ctrl.getSnapshot().currentStep).toBe(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenLastCalledWith("Prompt 2");
  });

  it("clears isPaused when skipToNext is invoked while paused so UI never shows Paused while streaming", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.start();
    ctrl.pause();
    expect(ctrl.getSnapshot().isPaused).toBe(true);

    ctrl.skipToNext();
    expect(ctrl.getSnapshot()).toEqual({
      isActive: true,
      isPaused: false,
      currentStep: 1,
      demoConversationId: "conv-demo",
    });
    expect(sendMessage).toHaveBeenCalledWith("Prompt 2");

    // Step 2 completes -> advances automatically because isPaused was cleared
    ctrl.onTurnCompleted("conv-demo");
    vi.advanceTimersByTime(1000);
    expect(ctrl.getSnapshot().currentStep).toBe(2);
    expect(sendMessage).toHaveBeenCalledWith("Prompt 3");
  });

  it("gates skipToNext while the current step is still in its pre-mutation starting window and handles rapid skip/stop cleanly", () => {
    const sendMessage = vi.fn();
    const cancelStream = vi.fn();
    const startNewConversation = vi.fn((_prompt?: string, onCreated?: (id: string) => void) => {
      onCreated?.("conv-demo");
    });

    const handlers = { sendMessage, startNewConversation, cancelStream };
    const ctrl = new DemoPlaybackController(handlers, {
      steps: STEPS,
      conversationTitle: "Demo",
    });

    ctrl.start();
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-demo",
      isCreating: false,
      isStepStarting: true,
    });

    // Rapid skip before step 1 mutation commits must be ignored
    ctrl.skipToNext();
    expect(ctrl.getSnapshot().currentStep).toBe(0);
    expect(sendMessage).not.toHaveBeenCalled();

    // Once first chunk arrives (isStepStarting=false), skip succeeds
    ctrl.syncContext({
      handlers,
      activeConversationId: "conv-demo",
      isCreating: false,
      isStepStarting: false,
    });
    ctrl.skipToNext();
    expect(ctrl.getSnapshot().currentStep).toBe(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);

    // Rapid stop immediately after skip cancels and leaves zero pending timers
    ctrl.stop();
    expect(ctrl.getSnapshot().isActive).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});
