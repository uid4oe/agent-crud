import {
  type QueryCacheNotifyEvent,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DisplayMessage } from "../../hooks/useChat";
import type { AgentTrace, Goal, Note, Task } from "../../types";
import { EntityPanelProvider } from "./EntityPanelContext";
import { MessageBubble } from "./MessageBubble";
import {
  computeWorkspaceDomainMask,
  isRelevantWorkspaceCacheEvent,
} from "./workspace-entity-cache";

const SAMPLE_TRACE: AgentTrace = {
  version: 1,
  routedAgent: "TaskAgent",
  rationale: "Task listing intent routed to TaskAgent",
  crossDomain: false,
  totalDurationMs: 25,
  tools: [
    {
      id: "t1",
      toolName: "list_tasks",
      agentName: "TaskAgent",
      domain: "task",
      access: "read",
      crossDomain: false,
      argsSummary: "status=pending",
      resultSummary: "Found 1 task",
      status: "ok",
      durationMs: 19,
    },
  ],
};

const SAMPLE_TASK: Task = {
  id: "task-1",
  title: "Ship release notes",
  description: "Summarize v2.4 release highlights",
  status: "pending",
  priority: "high",
  dueDate: null,
  tags: ["release"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_NOTE: Note = {
  id: "note-1",
  title: "Offsite ideas",
  content: "- Escape room\n- Dinner",
  category: "idea",
  tags: ["team"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_GOAL: Goal = {
  id: "goal-1",
  title: "Learn Japanese",
  description: "Reach JLPT N5",
  status: "active",
  category: "other",
  targetDate: null,
  milestones: [
    {
      id: "m1",
      goalId: "goal-1",
      title: "Master Hiragana",
      completed: true,
      sortOrder: 0,
      createdAt: "2026-04-15T10:00:00.000Z",
    },
    {
      id: "m2",
      goalId: "goal-1",
      title: "Master Katakana",
      completed: false,
      sortOrder: 1,
      createdAt: "2026-04-15T10:00:00.000Z",
    },
  ],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

function renderBubble(msg: DisplayMessage, queryClient?: QueryClient): string {
  const tree = (
    <EntityPanelProvider>
      <MessageBubble msg={msg} />
    </EntityPanelProvider>
  );
  return renderToStaticMarkup(
    queryClient ? <QueryClientProvider client={queryClient}>{tree}</QueryClientProvider> : tree,
  );
}

describe("MessageBubble", () => {
  it("renders Copy button and a quiet single-line domain pill without sparkles or redundant Agent suffix", () => {
    const withRouting = renderBubble({
      id: "msg-1",
      role: "model",
      content: "<routing-info>TaskAgent</routing-info>\nHere are your tasks.",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });
    expect(withRouting).toContain("Tasks");
    expect(withRouting).not.toContain("Tasks Agent");
    expect(withRouting).toContain('aria-label="Copy message"');

    const withoutRouting = renderBubble({
      id: "msg-2",
      role: "model",
      content: "Plain assistant reply without routing metadata.",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });
    expect(withoutRouting).toContain('aria-label="Copy message"');
    expect(withoutRouting).toContain("Plain assistant reply without routing metadata.");

    const streaming = renderBubble({
      id: "msg-3",
      role: "model",
      content: "Still streaming...",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: true,
    });
    expect(streaming).not.toContain('aria-label="Copy message"');

    const userMsg = renderBubble({
      id: "msg-4",
      role: "user",
      content: "List my tasks",
      createdAt: "2026-04-15T10:00:00.000Z",
    });
    expect(userMsg).toContain('aria-label="Copy message"');
    expect(userMsg).toContain("[@media(hover:hover)]:opacity-0");
    expect(userMsg).toContain('aria-live="polite"');
  });

  it("renders ONE single quiet disclosure line for trace messages with no double-stacked pill or fake latency", () => {
    const persisted = renderBubble({
      id: "msg-5",
      role: "model",
      content: [
        "<routing-info>TaskAgent</routing-info>",
        "Listed pending tasks.",
        `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      ].join("\n"),
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });
    expect(persisted).toContain("Tasks");
    expect(persisted).toContain("1 tool");
    expect(persisted).not.toContain("Tasks Agent");
    expect(persisted).not.toContain("Router →");
    expect(persisted).not.toContain("25ms");
    expect(persisted).not.toContain("<agent-trace>");

    const liveTrace: AgentTrace = {
      ...SAMPLE_TRACE,
      routedAgent: "NoteAgent",
      tools: [{ ...SAMPLE_TRACE.tools[0], status: "running", durationMs: 0 }],
    };
    const streamingWithLiveTrace = renderBubble({
      id: "streaming-active",
      role: "model",
      content: "<routing-info>NoteAgent</routing-info>\n",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: true,
      trace: liveTrace,
    });
    expect(streamingWithLiveTrace).toContain("Notes");
    expect(streamingWithLiveTrace).not.toContain("Notes Agent");
    expect(streamingWithLiveTrace).toContain("Running…");
  });

  it("renders Workspace pill, deduplicates duplicate-title chips, and caps inline chips at 4", () => {
    const duplicateTitleTask: Task = { ...SAMPLE_TASK, id: "task-2" };
    const extraTasks: Task[] = [
      { ...SAMPLE_TASK, id: "task-3", title: "Third task" },
      { ...SAMPLE_TASK, id: "task-4", title: "Fourth task" },
    ];
    const html = renderBubble({
      id: "msg-6",
      role: "model",
      content: [
        "<routing-info>RouterAgent</routing-info>",
        "Here is your workspace overview:",
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
        `<task-card>${JSON.stringify(duplicateTitleTask)}</task-card>`,
        `<task-card>${JSON.stringify(extraTasks[0])}</task-card>`,
        `<task-card>${JSON.stringify(extraTasks[1])}</task-card>`,
        `<note-card>${JSON.stringify(SAMPLE_NOTE)}</note-card>`,
        `<goal-card>${JSON.stringify(SAMPLE_GOAL)}</goal-card>`,
      ].join("\n"),
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });

    expect(html).toContain("Workspace");
    expect(html).not.toContain("Multi-Agent Router");
    expect(html.match(/>Ship release notes</g)?.length).toBe(1);
    expect(html).toContain('aria-label="Task: Ship release notes (high)"');
    expect(html).toContain("+1 more");
  });

  it("never crashes when an assistant message contains malformed inline entity card JSON", () => {
    const html = renderBubble({
      id: "msg-malformed",
      role: "model",
      content: [
        "Safe response text.",
        '<task-card>{"id":"t-bad","title":"Broken","status":null}</task-card>',
        '<note-card>{"id":"n-bad","title":"Broken","category":42}</note-card>',
        '<goal-card>{"id":"g-bad","title":"","status":"active","category":"fitness"}</goal-card>',
      ].join("\n"),
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });

    expect(html).toContain("Safe response text.");
    expect(html).not.toContain("Broken");
  });

  it("stabilizes incomplete streaming Markdown inline without rendering an orphan block cursor span", () => {
    const html = renderBubble({
      id: "streaming-active",
      role: "model",
      content: "Found **Sweden ",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: true,
    });

    expect(html).toContain("streaming-markdown");
    expect(html).toContain("<strong");
    expect(html).toContain("Sweden</strong>");
    expect(html).not.toContain("**");
    expect(html).not.toContain("w-2 h-4 ml-1 bg-gray-400");
  });

  it("renders accessible LoadingDots status, currentColor tangent AgentIcon, and hover-gated Copy button", () => {
    const waitingHtml = renderBubble({
      id: "streaming-loading",
      role: "model",
      content: "",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: true,
    });
    expect(waitingHtml).toContain('role="status"');
    expect(waitingHtml).toContain("Assistant is thinking");
    expect(waitingHtml).toContain('stroke="currentColor"');
    expect(waitingHtml).toContain('x1="10.34"');
    expect(waitingHtml).toContain('x2="7.11"');
    expect(waitingHtml).not.toContain("#4B5563");

    const completedHtml = renderBubble({
      id: "msg-hover",
      role: "model",
      content: [
        "All set.",
        `<goal-card>${JSON.stringify({ ...SAMPLE_GOAL, milestones: [] })}</goal-card>`,
      ].join("\n"),
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });
    expect(completedHtml).toContain("[@media(hover:hover)]:opacity-0");
    expect(completedHtml).not.toContain("opacity-70");
    expect(completedHtml).toContain("text-gray-500");
    expect(completedHtml).toContain(
      "h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7",
    );
    expect(completedHtml).toContain("p-1.5");
    expect(completedHtml).toContain("capitalize tabular-nums");
    expect(waitingHtml).toContain("bg-gray-500");
    expect(waitingHtml).not.toContain("bg-gray-400");

    const emptyReplyHtml = renderBubble({
      id: "msg-empty",
      role: "model",
      content: "",
      createdAt: "2026-04-15T10:00:00.000Z",
      isStreaming: false,
    });
    expect(emptyReplyHtml).toContain("No response");
    expect(emptyReplyHtml).toContain("text-ink-faded");
    expect(emptyReplyHtml).not.toContain("text-gray-400");
  });

  it("exposes entity type in chip aria-labels and hydrates live updates and removed state from React Query cache", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([["task", "list"], { input: { limit: 100 }, type: "query" }], {
      data: [{ ...SAMPLE_TASK, title: "Ship v2.5 release notes", status: "completed" }],
      total: 1,
      limit: 100,
      offset: 0,
    });
    queryClient.setQueryData([["note", "list"], { type: "query" }], {
      data: [],
      total: 0,
      limit: 50,
      offset: 0,
    });
    queryClient.setQueryData([["goal", "list"], { type: "query" }], {
      data: [
        {
          ...SAMPLE_GOAL,
          milestones: SAMPLE_GOAL.milestones.map((m) => ({ ...m, completed: true })),
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
    });

    const html = renderBubble(
      {
        id: "msg-hydrated",
        role: "model",
        content: [
          "Updated workspace items:",
          `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
          `<note-card>${JSON.stringify(SAMPLE_NOTE)}</note-card>`,
          `<goal-card>${JSON.stringify(SAMPLE_GOAL)}</goal-card>`,
        ].join("\n"),
        createdAt: "2026-04-15T10:00:00.000Z",
        isStreaming: false,
      },
      queryClient,
    );

    // Task hydrated with live title and completed status from cache with custom input params
    expect(html).toContain('aria-label="Task: Ship v2.5 release notes (done)"');
    expect(html).toContain("Ship v2.5 release notes");

    // Note missing from complete unfiltered cache shows accessible Removed treatment (no opacity-65)
    expect(html).toContain('aria-label="Note: Offsite ideas (removed)"');
    expect(html).toContain("Removed");
    expect(html).toContain("border-dashed border-gray-300");
    expect(html).toContain("text-ink-faded");
    expect(html).toContain("bg-gray-100 text-gray-600");
    expect(html).not.toContain("opacity-65");

    // Goal hydrated with live 2/2 milestone completion count
    expect(html).toContain('aria-label="Goal: Learn Japanese (2 of 2 milestones)"');
    expect(html).toContain("2/2");
  });

  it("ignores invalidated prefetched list caches and preserves newer card snapshots so new chat items never render as Removed", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData([["task", "list"], { input: { limit: 100 }, type: "query" }], {
      data: [{ ...SAMPLE_TASK, title: "Old title", updatedAt: "2026-04-15T09:00:00.000Z" }],
      total: 1,
      limit: 100,
      offset: 0,
    });
    // Simulate chat mutation invalidating an inactive prefetched query (e.g. mobile or other tab)
    await queryClient.invalidateQueries({
      queryKey: [["task", "list"]],
      refetchType: "none",
    });

    const newlyCreatedTask: Task = {
      ...SAMPLE_TASK,
      id: "task-newly-created",
      title: "Book flight to Stockholm",
      updatedAt: "2026-04-15T11:00:00.000Z",
    };

    const html = renderBubble(
      {
        id: "msg-stale-cache",
        role: "model",
        content: [
          "Added task:",
          `<task-card>${JSON.stringify(newlyCreatedTask)}</task-card>`,
          `<task-card>${JSON.stringify({ ...SAMPLE_TASK, title: "Newer edited title", updatedAt: "2026-04-15T11:05:00.000Z" })}</task-card>`,
        ].join("\n"),
        createdAt: "2026-04-15T11:05:00.000Z",
        isStreaming: false,
      },
      queryClient,
    );

    expect(html).toContain('aria-label="Task: Book flight to Stockholm (high)"');
    expect(html).not.toContain("Removed");
    expect(html).toContain("Newer edited title");
    expect(html).not.toContain("Old title");
  });

  it("scopes QueryCache subscriptions by entity domain and ignores invalidate-only noise", () => {
    const taskOnlyMask = computeWorkspaceDomainMask(["task"]);
    const taskAndGoalMask = computeWorkspaceDomainMask(["task", "goal"]);

    const makeEvent = (
      queryKey: unknown[],
      type: "updated" | "removed",
      actionType?: "success" | "setState" | "invalidate" | "fetch",
    ) =>
      ({
        type,
        query: { queryKey },
        ...(actionType ? { action: { type: actionType } } : {}),
      }) as unknown as QueryCacheNotifyEvent;

    expect(
      isRelevantWorkspaceCacheEvent(
        makeEvent([["task", "list"]], "updated", "success"),
        taskOnlyMask,
      ),
    ).toBe(true);
    expect(
      isRelevantWorkspaceCacheEvent(
        makeEvent([["task", "list"]], "updated", "setState"),
        taskOnlyMask,
      ),
    ).toBe(true);
    expect(
      isRelevantWorkspaceCacheEvent(makeEvent([["task", "list"]], "removed"), taskOnlyMask),
    ).toBe(true);
    expect(
      isRelevantWorkspaceCacheEvent(
        makeEvent([["task", "list"]], "updated", "invalidate"),
        taskOnlyMask,
      ),
    ).toBe(false);
    expect(
      isRelevantWorkspaceCacheEvent(
        makeEvent([["note", "list"]], "updated", "success"),
        taskOnlyMask,
      ),
    ).toBe(false);
    expect(
      isRelevantWorkspaceCacheEvent(
        makeEvent([["goal", "list"]], "updated", "success"),
        taskAndGoalMask,
      ),
    ).toBe(true);
    expect(
      isRelevantWorkspaceCacheEvent(makeEvent([["task", "list"]], "updated", "success"), 0),
    ).toBe(false);
  });
});
