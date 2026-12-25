import { describe, expect, it, vi } from "vitest";
import type { AgentTrace, Goal, Message, Note, Task } from "../types";
import {
  cancelPendingConversationCreate,
  computeBaselineMessageCount,
  detectEntitiesFromContent,
  executeStopDemo,
  hasSettledChatMessages,
  isSettledTurnPersisted,
  mergeChatMessages,
  type OptimisticUserMessage,
  type SettledTurn,
  shouldRestoreFailedDraft,
  toBaseDisplayMessages,
} from "./chat-messages";

const TASK_A: Task = {
  id: "task-a",
  title: "Book Stockholm flight",
  description: null,
  status: "pending",
  priority: "high",
  dueDate: null,
  tags: ["travel"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const TASK_B: Task = {
  ...TASK_A,
  id: "task-b",
  title: "Reserve hotel",
};

const NOTE_A: Note = {
  id: "note-a",
  title: "Stockholm trip checklist",
  content: "- Passport\n- Adapter",
  category: "personal",
  tags: ["travel"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const GOAL_A: Goal = {
  id: "goal-a",
  title: "Learn Swedish",
  description: null,
  status: "active",
  category: "other",
  targetDate: null,
  milestones: [],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

describe("detectEntitiesFromContent", () => {
  it("detects single task, note, and goal cards accurately", () => {
    expect(
      detectEntitiesFromContent(`Done!\n<task-card>${JSON.stringify(TASK_A)}</task-card>`),
    ).toEqual({
      primaryDomain: "tasks",
      entityIdsByDomain: { tasks: ["task-a"] },
    });

    expect(
      detectEntitiesFromContent(`Saved!\n<note-card>${JSON.stringify(NOTE_A)}</note-card>`),
    ).toEqual({
      primaryDomain: "notes",
      entityIdsByDomain: { notes: ["note-a"] },
    });

    expect(
      detectEntitiesFromContent(`Tracked!\n<goal-card>${JSON.stringify(GOAL_A)}</goal-card>`),
    ).toEqual({
      primaryDomain: "goals",
      entityIdsByDomain: { goals: ["goal-a"] },
    });
  });

  it("groups compound and multi-card messages with the first card as primaryDomain", () => {
    const compoundContent = [
      "<routing-info>TaskAgent</routing-info>",
      "Created both items for your trip:",
      `<task-card>${JSON.stringify(TASK_A)}</task-card>`,
      `<note-card>${JSON.stringify(NOTE_A)}</note-card>`,
    ].join("\n");

    expect(detectEntitiesFromContent(compoundContent)).toEqual({
      primaryDomain: "tasks",
      entityIdsByDomain: {
        tasks: ["task-a"],
        notes: ["note-a"],
      },
    });

    const multiDomainContent = [
      `<goal-card>${JSON.stringify(GOAL_A)}</goal-card>`,
      `<task-card>${JSON.stringify(TASK_A)}</task-card>`,
      `<task-card>${JSON.stringify(TASK_B)}</task-card>`,
      `<note-card>${JSON.stringify(NOTE_A)}</note-card>`,
    ].join("\n");

    expect(detectEntitiesFromContent(multiDomainContent)).toEqual({
      primaryDomain: "goals",
      entityIdsByDomain: {
        goals: ["goal-a"],
        tasks: ["task-a", "task-b"],
        notes: ["note-a"],
      },
    });
  });

  it("falls back to clean prose keywords when no cards exist and ignores metadata tags", () => {
    expect(detectEntitiesFromContent("You have no overdue tasks right now.")).toEqual({
      primaryDomain: "tasks",
      entityIdsByDomain: {},
    });

    expect(detectEntitiesFromContent("All your notes are neatly organized.")).toEqual({
      primaryDomain: "notes",
      entityIdsByDomain: {},
    });

    expect(detectEntitiesFromContent("Your milestone progress looks great!")).toEqual({
      primaryDomain: "goals",
      entityIdsByDomain: {},
    });

    const greetingTrace: AgentTrace = {
      version: 1,
      routedAgent: "RouterAgent",
      rationale: "Greeting answered directly without invoking task or note tools",
      crossDomain: false,
      totalDurationMs: 5,
      tools: [],
    };
    const greeting = [
      "<routing-info>RouterAgent</routing-info>",
      "Hello! How can I help you today?",
      `<agent-trace>${JSON.stringify(greetingTrace)}</agent-trace>`,
    ].join("\n");

    expect(detectEntitiesFromContent(greeting)).toBeNull();
  });
});

const TRACE_SAMPLE: AgentTrace = {
  version: 1,
  routedAgent: "TaskAgent",
  rationale: "Listed overdue tasks",
  crossDomain: false,
  totalDurationMs: 24,
  tools: [],
};

function makeMsg(id: string, role: "user" | "model", content: string): Message {
  return {
    id,
    role,
    content,
    createdAt: "2026-04-15T10:00:00.000Z",
  };
}

describe("isSettledTurnPersisted & mergeChatMessages", () => {
  it("holds the settled turn without blank flash until getMessages includes the persisted reply", () => {
    const serverBefore = [makeMsg("u1", "user", "Hi"), makeMsg("m1", "model", "Hello!")];
    const settledTurn: SettledTurn = {
      conversationId: "conv-1",
      userContent: "What's overdue?",
      modelContent: "You have 1 overdue task.",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };

    expect(isSettledTurnPersisted(serverBefore, settledTurn)).toBe(false);

    const bridged = mergeChatMessages({
      messages: serverBefore,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [settledTurn],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });

    expect(bridged?.map((m) => [m.id, m.role, m.content, m.isStreaming])).toEqual([
      ["u1", "user", "Hi", false],
      ["m1", "model", "Hello!", false],
      ["settled-user", "user", "What's overdue?", false],
      ["settled-model", "model", "You have 1 overdue task.", false],
    ]);
    expect(bridged?.[3].trace).toEqual(TRACE_SAMPLE);

    // Once refetch resolves, settled turn drops seamlessly with no duplicates
    const serverAfter = [
      ...serverBefore,
      makeMsg("u2", "user", "What's overdue?"),
      makeMsg("m2", "model", "You have 1 overdue task."),
    ];
    expect(isSettledTurnPersisted(serverAfter, settledTurn)).toBe(true);

    const persisted = mergeChatMessages({
      messages: serverAfter,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [settledTurn],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });

    expect(persisted?.map((m) => m.id)).toEqual(["u1", "m1", "u2", "m2"]);
  });

  it("avoids duplicating the user bubble when the server already persisted the user message", () => {
    const serverPartial = [
      makeMsg("u1", "user", "Hi"),
      makeMsg("m1", "model", "Hello!"),
      makeMsg("u2", "user", "Check tasks"),
    ];
    const settledTurn: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Check tasks",
      modelContent: "All clear.",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };

    expect(isSettledTurnPersisted(serverPartial, settledTurn)).toBe(false);

    const merged = mergeChatMessages({
      messages: serverPartial,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [settledTurn],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });

    expect(merged?.map((m) => [m.id, m.role, m.content])).toEqual([
      ["u1", "user", "Hi"],
      ["m1", "model", "Hello!"],
      ["u2", "user", "Check tasks"],
      ["settled-model", "model", "All clear."],
    ]);
  });

  it("retains repeated identical turns using baselineMessageCount until refetch grows the list", () => {
    const turn1Only = [
      makeMsg("u1", "user", "What's overdue?"),
      makeMsg("m1", "model", "No overdue tasks."),
    ];
    const repeatedTurn: SettledTurn = {
      conversationId: "conv-1",
      userContent: "What's overdue?",
      modelContent: "No overdue tasks.",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };

    expect(isSettledTurnPersisted(turn1Only, repeatedTurn)).toBe(false);

    const bridged = mergeChatMessages({
      messages: turn1Only,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [repeatedTurn],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });
    expect(bridged).toHaveLength(4);
    expect(bridged?.[2].id).toBe("settled-user");
    expect(bridged?.[3].id).toBe("settled-model");

    const bothPersisted = [
      ...turn1Only,
      makeMsg("u2", "user", "What's overdue?"),
      makeMsg("m2", "model", "No overdue tasks."),
    ];
    expect(isSettledTurnPersisted(bothPersisted, repeatedTurn)).toBe(true);
  });

  it("retains settled Turn 1 messages while Turn 2 streams before Turn 1 refetch resolves, and ignores other conversations", () => {
    const settledTurn1: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Ping",
      modelContent: "Pong",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 0,
    };

    const otherConv = mergeChatMessages({
      messages: [],
      activeConversationId: "conv-2",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [settledTurn1],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });
    expect(otherConv).toEqual([]);

    // Sending Turn 2 before Turn 1's getMessages refetch resolves must keep Turn 1 visible
    const whileTurn2Streaming = mergeChatMessages({
      messages: [],
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: { conversationId: "conv-1", content: "Next question" },
      settledTurns: [settledTurn1],
      streamingConversationId: "conv-1",
      streamingMessage: {
        id: "streaming-active",
        role: "model",
        content: "Working...",
        createdAt: new Date(0).toISOString(),
        isStreaming: true,
      },
      streamingTrace: TRACE_SAMPLE,
    });
    expect(whileTurn2Streaming?.map((m) => [m.id, m.content])).toEqual([
      ["settled-user", "Ping"],
      ["settled-model", "Pong"],
      ["optimistic-user", "Next question"],
      ["streaming-active", "Working..."],
    ]);

    // Once Turn 1 persists (and Turn 2's user message is also persisted), Turn 1 drops without duplicating
    const afterTurn1Persists = mergeChatMessages({
      messages: [
        makeMsg("u1", "user", "Ping"),
        makeMsg("m1", "model", "Pong"),
        makeMsg("u2", "user", "Next question"),
      ],
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: { conversationId: "conv-1", content: "Next question" },
      settledTurns: [settledTurn1],
      streamingConversationId: "conv-1",
      streamingMessage: {
        id: "streaming-active",
        role: "model",
        content: "Working...",
        createdAt: new Date(0).toISOString(),
        isStreaming: true,
      },
      streamingTrace: TRACE_SAMPLE,
    });
    expect(afterTurn1Persists?.map((m) => [m.id, m.content])).toEqual([
      ["u1", "Ping"],
      ["m1", "Pong"],
      ["u2", "Next question"],
      ["streaming-active", "Working..."],
    ]);

    // Multiple chained unpersisted settled turns remain ordered cleanly
    const settledTurn2: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Next question",
      modelContent: "Second answer",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };
    const bothSettled = mergeChatMessages({
      messages: [],
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [settledTurn1, settledTurn2],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });
    expect(bothSettled?.map((m) => [m.id, m.content])).toEqual([
      ["settled-user", "Ping"],
      ["settled-model", "Pong"],
      ["settled-user-1", "Next question"],
      ["settled-model-1", "Second answer"],
    ]);

    const empty = mergeChatMessages({
      messages: undefined,
      activeConversationId: null,
      isCreating: false,
      optimisticUserMessage: null,
      settledTurns: [],
      streamingConversationId: null,
      streamingMessage: null,
      streamingTrace: null,
    });
    expect(empty).toBeUndefined();
  });

  it("returns undefined baseline when cache is unpopulated so prior history does not discard a new settled turn", () => {
    const baseline = computeBaselineMessageCount(undefined, "conv-1", null);
    expect(baseline).toBeUndefined();

    const settledTurn: SettledTurn = {
      conversationId: "conv-1",
      userContent: "New question",
      modelContent: "Fresh answer",
      trace: TRACE_SAMPLE,
      baselineMessageCount: baseline,
    };

    const existingHistory = [
      makeMsg("u1", "user", "Old question 1"),
      makeMsg("m1", "model", "Old answer 1"),
      makeMsg("u2", "user", "Old question 2"),
      makeMsg("m2", "model", "Old answer 2"),
    ];

    expect(isSettledTurnPersisted(existingHistory, settledTurn)).toBe(false);

    const persisted = [
      ...existingHistory,
      makeMsg("u3", "user", "New question"),
      makeMsg("m3", "model", "Fresh answer"),
    ];
    expect(isSettledTurnPersisted(persisted, settledTurn)).toBe(true);
  });

  it("accounts for an unpersisted prior settled turn during rapid follow-up turns", () => {
    const cachedBeforeTurn1 = [makeMsg("u1", "user", "Hi"), makeMsg("m1", "model", "Hello!")];
    const priorSettled: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Turn 2 question",
      modelContent: "Turn 2 answer",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };

    const turn3Baseline = computeBaselineMessageCount(cachedBeforeTurn1, "conv-1", priorSettled);
    expect(turn3Baseline).toBe(4);

    const turn3Settled: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Turn 3 question",
      modelContent: "Turn 3 answer",
      trace: TRACE_SAMPLE,
      baselineMessageCount: turn3Baseline,
    };

    // Turn 2's refetch arrives (length 4) — must NOT falsely mark Turn 3 as persisted
    const afterTurn2Refetch = [
      ...cachedBeforeTurn1,
      makeMsg("u2", "user", "Turn 2 question"),
      makeMsg("m2", "model", "Turn 2 answer"),
    ];
    expect(isSettledTurnPersisted(afterTurn2Refetch, turn3Settled)).toBe(false);

    // Once Turn 3's refetch arrives (length 6), Turn 3 is persisted
    const afterTurn3Refetch = [
      ...afterTurn2Refetch,
      makeMsg("u3", "user", "Turn 3 question"),
      makeMsg("m3", "model", "Turn 3 answer"),
    ];
    expect(isSettledTurnPersisted(afterTurn3Refetch, turn3Settled)).toBe(true);

    // Partial persistence of prior user message adds only +1 instead of +2
    const cachedWithPriorUser = [...cachedBeforeTurn1, makeMsg("u2", "user", "Turn 2 question")];
    expect(computeBaselineMessageCount(cachedWithPriorUser, "conv-1", priorSettled)).toBe(4);

    // Earlier cancelled identical user message already in baseline (length === baseline) must still add +2
    const cancelledBaseline = [makeMsg("u1", "user", "Retry me")];
    const retrySettled: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Retry me",
      modelContent: "Done",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 1,
    };
    expect(computeBaselineMessageCount(cancelledBaseline, "conv-1", retrySettled)).toBe(3);

    // Chained 3+ rapid turns while cache lags preserves accumulated baseline across turns
    const turn4Baseline = computeBaselineMessageCount(cachedBeforeTurn1, "conv-1", turn3Settled);
    expect(turn4Baseline).toBe(6);
  });

  it("restores failed drafts only when the failed turn still belongs to the active conversation", () => {
    expect(
      shouldRestoreFailedDraft({
        failedConversationId: "conv-a",
        activeConversationId: "conv-a",
        alreadyPersisted: false,
      }),
    ).toBe(true);

    // Navigating away to conv-b or /chat (null) must never inject conv-a's draft
    expect(
      shouldRestoreFailedDraft({
        failedConversationId: "conv-a",
        activeConversationId: "conv-b",
        alreadyPersisted: false,
      }),
    ).toBe(false);
    expect(
      shouldRestoreFailedDraft({
        failedConversationId: "conv-a",
        activeConversationId: null,
        alreadyPersisted: false,
      }),
    ).toBe(false);

    // Already-persisted user messages are not restored either
    expect(
      shouldRestoreFailedDraft({
        failedConversationId: "conv-a",
        activeConversationId: "conv-a",
        alreadyPersisted: true,
      }),
    ).toBe(false);
  });

  it("preserves exact object references (===) for historical, settled, and optimistic messages across successive streaming chunks", () => {
    const history = [
      makeMsg("u1", "user", "List my tasks"),
      makeMsg("m1", "model", "Here are your tasks."),
    ];
    const baseMessages = toBaseDisplayMessages(history);
    const optimisticUserMessage: OptimisticUserMessage = {
      conversationId: "conv-1",
      content: "Summarize my week",
    };
    const settledTurn: SettledTurn = {
      conversationId: "conv-1",
      userContent: "Check goals",
      modelContent: "All goals are active.",
      trace: TRACE_SAMPLE,
      baselineMessageCount: 2,
    };

    const chunk1 = mergeChatMessages({
      messages: history,
      baseMessages,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage,
      settledTurns: [settledTurn],
      streamingConversationId: "conv-1",
      streamingMessage: {
        id: "streaming-active",
        role: "model",
        content: "Here",
        createdAt: new Date(0).toISOString(),
        isStreaming: true,
        trace: TRACE_SAMPLE,
      },
      streamingTrace: TRACE_SAMPLE,
    });

    const chunk2 = mergeChatMessages({
      messages: history,
      baseMessages,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage,
      settledTurns: [settledTurn],
      streamingConversationId: "conv-1",
      streamingMessage: {
        id: "streaming-active",
        role: "model",
        content: "Here is your summary",
        createdAt: new Date(0).toISOString(),
        isStreaming: true,
        trace: TRACE_SAMPLE,
      },
      streamingTrace: TRACE_SAMPLE,
    });

    // Also verify direct calls without pre-computed baseMessages keep === identity
    const chunk3Direct = mergeChatMessages({
      messages: history,
      activeConversationId: "conv-1",
      isCreating: false,
      optimisticUserMessage,
      settledTurns: [settledTurn],
      streamingConversationId: "conv-1",
      streamingMessage: {
        id: "streaming-active",
        role: "model",
        content: "Here is your summary for this week.",
        createdAt: new Date(0).toISOString(),
        isStreaming: true,
        trace: TRACE_SAMPLE,
      },
      streamingTrace: TRACE_SAMPLE,
    });

    expect(chunk1).toHaveLength(6);
    expect(chunk2).toHaveLength(6);
    expect(chunk3Direct).toHaveLength(6);

    // Historical server messages stay strictly === across every streaming chunk
    expect(chunk1?.[0]).toBe(chunk2?.[0]);
    expect(chunk1?.[1]).toBe(chunk2?.[1]);
    expect(chunk1?.[0]).toBe(chunk3Direct?.[0]);
    expect(chunk1?.[1]).toBe(chunk3Direct?.[1]);

    // Settled and optimistic messages stay strictly === while streaming advances
    expect(chunk1?.[2]).toBe(chunk2?.[2]);
    expect(chunk1?.[3]).toBe(chunk2?.[3]);
    expect(chunk1?.[4]).toBe(chunk2?.[4]);

    // Only the active streaming message changes per chunk
    expect(chunk1?.[5]).not.toBe(chunk2?.[5]);
    expect(chunk2?.[5].content).toBe("Here is your summary");
    expect(chunk3Direct?.[5].content).toBe("Here is your summary for this week.");
  });
});

describe("hasSettledChatMessages & executeStopDemo", () => {
  it("preserves settled turns without calling resetChatState when stopping Auto Demo mid-conversation", () => {
    const stopDemo = vi.fn();
    const resetChatState = vi.fn();
    const clearFilter = vi.fn();
    const clearHighlight = vi.fn();
    const closePanel = vi.fn();
    const navigateToChatHome = vi.fn();

    const messagesWithSettledTurn = [
      { ...makeMsg("settled-user", "user", "Plan my week"), isStreaming: false },
      { ...makeMsg("settled-model", "model", "Here is your weekly summary."), isStreaming: false },
      { ...makeMsg("optimistic-user", "user", "Next step"), isStreaming: false },
      { ...makeMsg("streaming-active", "model", "Working"), isStreaming: true },
    ];

    expect(hasSettledChatMessages(messagesWithSettledTurn)).toBe(true);

    const outcome = executeStopDemo({
      messages: messagesWithSettledTurn,
      stopDemo,
      resetChatState,
      clearFilter,
      clearHighlight,
      closePanel,
      navigateToChatHome,
    });

    expect(outcome).toEqual({ keptConversation: true });
    expect(stopDemo).toHaveBeenCalledTimes(1);
    expect(clearFilter).toHaveBeenCalledTimes(1);
    expect(clearHighlight).toHaveBeenCalledTimes(1);
    expect(resetChatState).not.toHaveBeenCalled();
    expect(closePanel).not.toHaveBeenCalled();
    expect(navigateToChatHome).not.toHaveBeenCalled();
  });

  it("resets chat state, closes the panel, and returns to /chat when stopping before any turn settles", () => {
    const stopDemo = vi.fn();
    const resetChatState = vi.fn();
    const clearFilter = vi.fn();
    const clearHighlight = vi.fn();
    const closePanel = vi.fn();
    const navigateToChatHome = vi.fn();

    const unsettledMessages = [
      { ...makeMsg("optimistic-user", "user", "Plan my week"), isStreaming: false },
      { ...makeMsg("streaming-loading", "model", ""), isStreaming: true },
    ];

    expect(hasSettledChatMessages(undefined)).toBe(false);
    expect(hasSettledChatMessages([])).toBe(false);
    expect(hasSettledChatMessages(unsettledMessages)).toBe(false);

    const outcome = executeStopDemo({
      messages: unsettledMessages,
      stopDemo,
      resetChatState,
      clearFilter,
      clearHighlight,
      closePanel,
      navigateToChatHome,
    });

    expect(outcome).toEqual({ keptConversation: false });
    expect(stopDemo).toHaveBeenCalledTimes(1);
    expect(clearFilter).toHaveBeenCalledTimes(1);
    expect(clearHighlight).toHaveBeenCalledTimes(1);
    expect(resetChatState).toHaveBeenCalledTimes(1);
    expect(closePanel).toHaveBeenCalledTimes(1);
    expect(navigateToChatHome).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight conversation creation when stopping Auto Demo from an existing settled conversation", () => {
    let generation = 3;
    let activeCreateGen: number | null = 3;
    let optimisticUserMessage: OptimisticUserMessage | null = {
      conversationId: null,
      content: "Create a high priority task",
    };
    const resetCreateConversation = vi.fn();
    const resetChatState = vi.fn();
    const clearFilter = vi.fn();
    const clearHighlight = vi.fn();
    const closePanel = vi.fn();
    const navigateToChatHome = vi.fn();

    const existingSettledMessages = [
      { ...makeMsg("u1", "user", "Existing question"), isStreaming: false },
      { ...makeMsg("m1", "model", "Existing answer"), isStreaming: false },
    ];

    const cancelStream = () => {
      const result = cancelPendingConversationCreate({
        generation,
        activeCreateGen,
        resetCreateConversation,
        clearPendingOptimisticMessage: () => {
          if (optimisticUserMessage?.conversationId === null) {
            optimisticUserMessage = null;
          }
        },
      });
      generation = result.nextGeneration;
      activeCreateGen = result.nextActiveCreateGen;
    };

    const outcome = executeStopDemo({
      messages: existingSettledMessages,
      stopDemo: cancelStream,
      resetChatState,
      clearFilter,
      clearHighlight,
      closePanel,
      navigateToChatHome,
    });

    expect(outcome).toEqual({ keptConversation: true });
    expect(resetChatState).not.toHaveBeenCalled();
    expect(resetCreateConversation).toHaveBeenCalledTimes(1);
    expect(generation).toBe(4);
    expect(activeCreateGen).toBeNull();
    expect(optimisticUserMessage).toBeNull();

    // Calling cancel again when no creation is active is a clean no-op
    const noop = cancelPendingConversationCreate({
      generation,
      activeCreateGen,
      resetCreateConversation,
      clearPendingOptimisticMessage: vi.fn(),
    });
    expect(noop).toEqual({ cancelled: false, nextGeneration: 4, nextActiveCreateGen: null });
    expect(resetCreateConversation).toHaveBeenCalledTimes(1);
  });
});
