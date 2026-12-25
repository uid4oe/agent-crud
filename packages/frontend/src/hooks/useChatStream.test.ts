import { describe, expect, it, vi } from "vitest";
import type { AgentTrace } from "../types";
import {
  ChatStreamController,
  computeSubscriptionInputKey,
  shouldResetSameInputSubscription,
} from "./useChatStream";

const SAMPLE_TRACE: AgentTrace = {
  version: 1,
  routedAgent: "TaskAgent",
  rationale: "Listed tasks",
  crossDomain: false,
  totalDurationMs: 22,
  tools: [],
};

describe("ChatStreamController & subscription reset helpers", () => {
  it("resets isStreaming cleanly when subscription completes without a done: true chunk", () => {
    const onComplete = vi.fn();
    const onCancel = vi.fn();
    const onError = vi.fn();
    const ctrl = new ChatStreamController({ onComplete, onCancel, onError });

    ctrl.startStream({ conversationId: "conv-1", message: "List tasks" });
    const runId = ctrl.getSnapshot().streamingRequest!.runId;
    expect(ctrl.getSnapshot().isStreaming).toBe(true);

    ctrl.handleStarted(runId);
    ctrl.handleData(runId, {
      conversationId: "conv-1",
      text: "Partial ",
      done: false,
      trace: SAMPLE_TRACE,
    });
    expect(ctrl.getSnapshot().streamingContent).toBe("Partial ");

    // Server closes subscription without emitting done: true
    ctrl.handleComplete(runId);

    expect(ctrl.getSnapshot()).toEqual({
      streamingContent: "",
      streamingTrace: null,
      isStreaming: false,
      streamingRequest: null,
    });
    expect(onComplete).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledWith("conv-1");
  });

  it("does not double-fire onCancel when handleComplete runs after a normal done: true chunk", () => {
    const onComplete = vi.fn();
    const onCancel = vi.fn();
    const ctrl = new ChatStreamController({ onComplete, onCancel });

    ctrl.startStream({ conversationId: "conv-1", message: "Hi" });
    const runId = ctrl.getSnapshot().streamingRequest!.runId;

    ctrl.handleData(runId, {
      conversationId: "conv-1",
      text: "Hello!",
      done: false,
      trace: SAMPLE_TRACE,
    });
    ctrl.handleData(runId, {
      conversationId: "conv-1",
      text: "",
      done: true,
      trace: SAMPLE_TRACE,
    });
    ctrl.handleComplete(runId);

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("conv-1", "Hello!", SAMPLE_TRACE);
    expect(onCancel).not.toHaveBeenCalled();
    expect(ctrl.getSnapshot().isStreaming).toBe(false);
  });

  it("signals a forced subscription reset when cancelStream + startStream are batched with identical input", () => {
    const onComplete = vi.fn();
    const onCancel = vi.fn();
    const ctrl = new ChatStreamController({ onComplete, onCancel });

    const input = { conversationId: "conv-1", message: "Retry exact same prompt" };
    ctrl.startStream(input);
    const firstReq = ctrl.getSnapshot().streamingRequest!;
    const prevRecord = {
      runId: firstReq.runId,
      key: computeSubscriptionInputKey(firstReq.input),
    };

    // Batched cancel + restart with identical (conversationId, message)
    ctrl.cancelStream();
    ctrl.startStream({ ...input });
    const secondReq = ctrl.getSnapshot().streamingRequest!;

    expect(secondReq.runId).toBeGreaterThan(firstReq.runId);
    expect(shouldResetSameInputSubscription(prevRecord, secondReq)).toBe(true);

    // Stale events from the superseded runId must be ignored
    ctrl.handleData(firstReq.runId, {
      conversationId: "conv-1",
      text: "stale",
      done: false,
    });
    ctrl.handleComplete(firstReq.runId);
    expect(ctrl.getSnapshot().isStreaming).toBe(true);
    expect(ctrl.getSnapshot().streamingContent).toBe("");

    // Different input changes the tRPC queryKey natively and does not need a manual reset
    const differentReq = {
      runId: secondReq.runId + 1,
      input: { conversationId: "conv-1", message: "Different prompt" },
    };
    expect(
      shouldResetSameInputSubscription(
        { runId: secondReq.runId, key: computeSubscriptionInputKey(secondReq.input) },
        differentReq,
      ),
    ).toBe(false);
    expect(shouldResetSameInputSubscription(null, secondReq)).toBe(false);
  });

  it("resets streaming state and forwards error on handleError", () => {
    const onComplete = vi.fn();
    const onError = vi.fn();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ctrl = new ChatStreamController({ onComplete, onError });

    ctrl.startStream({ conversationId: "conv-2", message: "Trigger error" });
    const runId = ctrl.getSnapshot().streamingRequest!.runId;

    ctrl.handleError(runId, new Error("Socket closed"));
    errorSpy.mockRestore();

    expect(ctrl.getSnapshot().isStreaming).toBe(false);
    expect(ctrl.getSnapshot().streamingRequest).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe("Socket closed");
    expect(onError.mock.calls[0][1]).toBe("conv-2");
  });
});
