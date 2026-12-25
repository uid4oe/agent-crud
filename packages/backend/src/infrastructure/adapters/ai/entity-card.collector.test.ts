import { createEvent, createEventActions, type Event } from "@google/adk";
import { describe, expect, it, vi } from "vitest";
import type { AgentTrace } from "../../../domain/index.js";
import {
  AgentTraceTracker,
  classifyAgentDomain,
  classifyToolAccess,
  classifyToolDomain,
  collectCards,
  extractRoutingAgent,
  formatAgentTrace,
  formatCards,
  formatRoutingInfo,
  isCrossDomainTool,
  redactSecrets,
  resolveRoutingAgent,
  summarizeToolArgs,
  summarizeToolResult,
} from "./entity-card.collector.js";
import type { EntityCard } from "./types.js";

function makeFunctionResponseEvent(toolName: string, response: unknown): Event {
  return createEvent({
    content: {
      parts: [
        {
          functionResponse: {
            name: toolName,
            response: response as Record<string, unknown>,
          },
        },
      ],
    },
  });
}

describe("collectCards", () => {
  it("collects a task card from create_task response", () => {
    const cards: EntityCard[] = [];
    const taskJson = JSON.stringify({ id: "t-1", title: "Buy milk", status: "pending" });
    const event = makeFunctionResponseEvent("create_task", taskJson);

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
    expect(cards[0].type).toBe("task");
    expect(cards[0].data).toEqual({ id: "t-1", title: "Buy milk", status: "pending" });
  });

  it("collects a note card from update_note response", () => {
    const cards: EntityCard[] = [];
    const noteJson = JSON.stringify({ id: "n-1", title: "Meeting notes" });
    const event = makeFunctionResponseEvent("update_note", noteJson);

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
    expect(cards[0].type).toBe("note");
  });

  it("collects a goal card from get_goal_by_id response", () => {
    const cards: EntityCard[] = [];
    const goalJson = JSON.stringify({ id: "g-1", title: "Get fit" });
    const event = makeFunctionResponseEvent("get_goal_by_id", goalJson);

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
    expect(cards[0].type).toBe("goal");
  });

  it("collects valid entity whose title or content contains 'not found' or 'Error'", () => {
    const cards: EntityCard[] = [];
    const taskJson = JSON.stringify({
      id: "t-404",
      title: "Fix 404 not found page",
      description: "Error shown when item not found",
    });
    const noteJson = JSON.stringify({
      id: "n-404",
      title: "Error handling guide",
      content: "No results not found troubleshooting",
    });

    collectCards(makeFunctionResponseEvent("create_task", taskJson), cards);
    collectCards(makeFunctionResponseEvent("create_note", noteJson), cards);

    expect(cards).toHaveLength(2);
    expect(cards[0].data.id).toBe("t-404");
    expect(cards[1].data.id).toBe("n-404");
  });

  it("deduplicates cards by type + id and retains freshest payload", () => {
    const cards: EntityCard[] = [];
    const initial = JSON.stringify({ id: "t-1", title: "Buy milk", status: "pending" });
    const updated = JSON.stringify({ id: "t-1", title: "Buy milk", status: "completed" });
    const noteSameId = JSON.stringify({ id: "t-1", title: "Same ID, different domain" });

    collectCards(makeFunctionResponseEvent("get_task_by_id", initial), cards);
    collectCards(makeFunctionResponseEvent("update_task", updated), cards);
    collectCards(makeFunctionResponseEvent("create_note", noteSameId), cards);

    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual({
      type: "task",
      data: { id: "t-1", title: "Buy milk", status: "completed" },
    });
    expect(cards[1].type).toBe("note");
  });

  it("collects multiple cards from array response", () => {
    const cards: EntityCard[] = [];
    const tasksJson = JSON.stringify([
      { id: "t-1", title: "Task 1" },
      { id: "t-2", title: "Task 2" },
    ]);
    const event = makeFunctionResponseEvent("list_tasks", tasksJson);

    collectCards(event, cards);

    expect(cards).toHaveLength(2);
    expect(cards[0].data).toEqual({ id: "t-1", title: "Task 1" });
    expect(cards[1].data).toEqual({ id: "t-2", title: "Task 2" });
  });

  it("skips non-entity tools", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("get_task_statistics", '"5 tasks"');

    collectCards(event, cards);

    expect(cards).toHaveLength(0);
  });

  it("skips error responses", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("create_task", "Error: something went wrong");

    collectCards(event, cards);

    expect(cards).toHaveLength(0);
  });

  it("skips 'not found' responses", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("get_task_by_id", "Task not found");

    collectCards(event, cards);

    expect(cards).toHaveLength(0);
  });

  it("skips 'No tasks' responses", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("list_tasks", "No tasks found");

    collectCards(event, cards);

    expect(cards).toHaveLength(0);
  });

  it("handles nested response.output format", () => {
    const cards: EntityCard[] = [];
    const taskJson = JSON.stringify({ id: "t-1", title: "Test" });
    const event = makeFunctionResponseEvent("create_task", { output: taskJson });

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
  });

  it("handles nested response.result format", () => {
    const cards: EntityCard[] = [];
    const taskJson = JSON.stringify({ id: "t-1", title: "Test" });
    const event = makeFunctionResponseEvent("create_task", { result: taskJson });

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
  });

  it("handles pre-parsed structured object response directly", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("create_task", { id: "t-obj", title: "Direct object" });

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
    expect(cards[0].data.id).toBe("t-obj");
  });

  it("skips invalid JSON gracefully", () => {
    const cards: EntityCard[] = [];
    const event = makeFunctionResponseEvent("create_task", "not json at all {");

    collectCards(event, cards);

    expect(cards).toHaveLength(0);
  });

  it("skips events without content.parts", () => {
    const cards: EntityCard[] = [];
    collectCards(createEvent(), cards);
    collectCards(createEvent({ content: {} }), cards);
    expect(cards).toHaveLength(0);
  });

  it("skips array items without id", () => {
    const cards: EntityCard[] = [];
    const json = JSON.stringify([{ title: "No id" }, { id: "t-1", title: "Has id" }]);
    const event = makeFunctionResponseEvent("list_tasks", json);

    collectCards(event, cards);

    expect(cards).toHaveLength(1);
    expect(cards[0].data).toEqual({ id: "t-1", title: "Has id" });
  });
});

describe("formatCards", () => {
  it("formats cards as custom XML tags", () => {
    const cards: EntityCard[] = [
      { type: "task", data: { id: "t-1", title: "Buy milk" } },
      { type: "note", data: { id: "n-1", title: "Note" } },
    ];

    const result = formatCards(cards);

    expect(result).toContain("<task-card>");
    expect(result).toContain("</task-card>");
    expect(result).toContain("<note-card>");
    expect(result).toContain("</note-card>");
    expect(result).toContain('"Buy milk"');
  });

  it("returns empty string for no cards", () => {
    expect(formatCards([])).toBe("");
  });
});

describe("extractRoutingAgent", () => {
  it("extracts known specialist agent name from author", () => {
    expect(extractRoutingAgent(createEvent({ author: "TaskAgent" }))).toBe("TaskAgent");
    expect(extractRoutingAgent(createEvent({ author: "NoteAgent" }))).toBe("NoteAgent");
    expect(extractRoutingAgent(createEvent({ author: "GoalAgent" }))).toBe("GoalAgent");
  });

  it("recognizes RouterAgent when no specialist transfer is present", () => {
    expect(extractRoutingAgent(createEvent({ author: "RouterAgent" }))).toBe("RouterAgent");
  });

  it("prefers specialist target from transferToAgent action over RouterAgent author", () => {
    const event = createEvent({
      author: "RouterAgent",
      actions: createEventActions({ transferToAgent: "NoteAgent" }),
    });
    expect(extractRoutingAgent(event)).toBe("NoteAgent");
  });

  it("prefers specialist target from transfer_to_agent functionCall over RouterAgent author", () => {
    const event = createEvent({
      author: "RouterAgent",
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              name: "transfer_to_agent",
              args: { agent_name: "GoalAgent" },
            },
          },
        ],
      },
    });
    expect(extractRoutingAgent(event)).toBe("GoalAgent");
  });

  it("returns null for unknown author", () => {
    const event = createEvent({ author: "UnknownAgent" });
    expect(extractRoutingAgent(event)).toBeNull();
  });

  it("returns null when no author", () => {
    expect(extractRoutingAgent(createEvent())).toBeNull();
  });
});

describe("resolveRoutingAgent", () => {
  it("upgrades RouterAgent to specialist agent when delegation arrives", () => {
    const first = resolveRoutingAgent(null, createEvent({ author: "RouterAgent" }));
    expect(first).toBe("RouterAgent");

    const upgraded = resolveRoutingAgent(first, createEvent({ author: "TaskAgent" }));
    expect(upgraded).toBe("TaskAgent");

    // Once a specialist is chosen, keeps specialist even if RouterAgent emits a later event
    const kept = resolveRoutingAgent(upgraded, createEvent({ author: "RouterAgent" }));
    expect(kept).toBe("TaskAgent");
  });
});

describe("formatRoutingInfo & formatAgentTrace", () => {
  it("wraps agent name in routing-info tags", () => {
    expect(formatRoutingInfo("TaskAgent")).toBe("<routing-info>TaskAgent</routing-info>");
  });

  it("formats agent trace with leading newline and JSON payload", () => {
    const trace: AgentTrace = {
      version: 1,
      routedAgent: "TaskAgent",
      rationale: "Delegated to TaskAgent via RouterAgent",
      crossDomain: false,
      totalDurationMs: 18,
      tools: [],
    };
    expect(formatAgentTrace(trace)).toBe(`\n<agent-trace>${JSON.stringify(trace)}</agent-trace>`);
  });
});

describe("tool classification helpers", () => {
  it("classifies tool domains including tag, milestone, and cross-domain tools", () => {
    expect(classifyToolDomain("list_tasks")).toBe("task");
    expect(classifyToolDomain("create_other_task")).toBe("task");
    expect(classifyToolDomain("search_notes")).toBe("note");
    expect(classifyToolDomain("get_all_tags")).toBe("note");
    expect(classifyToolDomain("create_other_note")).toBe("note");
    expect(classifyToolDomain("create_goal")).toBe("goal");
    expect(classifyToolDomain("toggle_milestone")).toBe("goal");
    expect(classifyToolDomain("search_other_goals")).toBe("goal");
    expect(classifyToolDomain("unknown_tool")).toBe("router");
  });

  it("classifies agent domains accurately", () => {
    expect(classifyAgentDomain("TaskAgent")).toBe("task");
    expect(classifyAgentDomain("NoteAgent")).toBe("note");
    expect(classifyAgentDomain("GoalAgent")).toBe("goal");
    expect(classifyAgentDomain("RouterAgent")).toBe("router");
  });

  it("classifies read vs write tool access", () => {
    expect(classifyToolAccess("list_tasks")).toBe("read");
    expect(classifyToolAccess("get_note_by_id")).toBe("read");
    expect(classifyToolAccess("search_other_goals")).toBe("read");
    expect(classifyToolAccess("get_all_tags")).toBe("read");
    expect(classifyToolAccess("create_task")).toBe("write");
    expect(classifyToolAccess("update_note")).toBe("write");
    expect(classifyToolAccess("delete_goal")).toBe("write");
    expect(classifyToolAccess("bulk_update_tasks")).toBe("write");
    expect(classifyToolAccess("toggle_milestone")).toBe("write");
  });

  it("detects cross-domain tools by _other_ suffix or domain mismatch", () => {
    expect(isCrossDomainTool("list_tasks", "TaskAgent")).toBe(false);
    expect(isCrossDomainTool("create_other_note", "TaskAgent")).toBe(true);
    expect(isCrossDomainTool("search_notes", "TaskAgent")).toBe(true);
    expect(isCrossDomainTool("toggle_milestone", "GoalAgent")).toBe(false);
    expect(isCrossDomainTool("list_tasks", "RouterAgent")).toBe(false);
  });
});

describe("summarizeToolArgs", () => {
  it("returns {} for empty or non-record args", () => {
    expect(summarizeToolArgs(undefined)).toBe("{}");
    expect(summarizeToolArgs(null)).toBe("{}");
    expect(summarizeToolArgs({})).toBe("{}");
    expect(summarizeToolArgs({ title: undefined })).toBe("{}");
  });

  it("prioritizes high-signal keys, formats arrays concisely, and redacts sensitive keys", () => {
    const fakeShortKey = ["sk", "123456"].join("-");
    const summary = summarizeToolArgs({
      extra: "value",
      apiKey: fakeShortKey,
      password: "secret",
      tags: ["work", "urgent", "q1", "extra"],
      ids: ["1", "2"],
      title: "Buy milk",
    });

    expect(summary).toContain('title="Buy milk"');
    expect(summary).toContain("ids=[2 ids]");
    expect(summary).toContain("tags=[work, urgent, q1, +1]");
    expect(summary).toContain("apiKey=[redacted]");
    expect(summary).toContain("password=[redacted]");
    expect(summary).not.toContain(fakeShortKey);
    expect(summary).not.toContain("secret");
  });

  it("bounds long argument summaries to maxLength", () => {
    const summary = summarizeToolArgs({
      title: "A".repeat(200),
      description: "B".repeat(300),
      content: "C".repeat(300),
      query: "D".repeat(200),
    });
    expect(summary.length).toBeLessThanOrEqual(140);
    expect(summary.endsWith("...")).toBe(true);
  });

  it("redacts credential-shaped values even under non-sensitive keys and before truncation", () => {
    const openaiKey = ["sk", "proj", "abc12345678901234567890"].join("-");
    const geminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const bearerTok = ["Bearer ", "eyJ", "hbGciOiJIUzI1NiJ9.payload.sig=="].join("");
    const githubPat = ["ghp", "1234567890abcdef1234567890abcdef1234"].join("_");
    const langfuseSecret = ["sk", "lf", "1234567890abcdef"].join("-");
    const langfusePublic = ["pk", "lf", "1234567890abcdef"].join("-");
    const githubFineGrained = ["github", "pat", "11ABCDEF0123456789abcdef"].join("_");

    expect(
      redactSecrets(
        `keys: ${openaiKey}, ${geminiKey}, ${bearerTok}, ${githubPat}, ${langfuseSecret}, ${langfusePublic}, ${githubFineGrained}`,
      ),
    ).toBe(
      "keys: [redacted], [redacted], [redacted], [redacted], [redacted], [redacted], [redacted]",
    );

    const argsSummary = summarizeToolArgs({
      title: `Rotate ${openaiKey} soon`,
      description: `Use ${geminiKey} and ${langfusePublic}`,
      content: `Auth header: ${bearerTok}`,
      tags: [githubPat, githubFineGrained, "security"],
    });

    expect(argsSummary).not.toContain(openaiKey.slice(0, 8));
    expect(argsSummary).not.toContain(geminiKey.slice(0, 6));
    expect(argsSummary).not.toContain(bearerTok.slice(7, 15));
    expect(argsSummary).not.toContain(githubPat.slice(0, 6));
    expect(argsSummary).not.toContain(langfusePublic.slice(0, 6));
    expect(argsSummary).not.toContain(githubFineGrained.slice(0, 11));
    expect(argsSummary).toContain("[redacted]");

    const resultSummary = summarizeToolResult({
      error: `Request failed with ${bearerTok}, ${geminiKey}, and ${langfuseSecret}`,
    });
    expect(resultSummary.status).toBe("error");
    expect(resultSummary.summary).not.toContain(bearerTok.slice(7, 15));
    expect(resultSummary.summary).not.toContain(geminiKey.slice(0, 6));
    expect(resultSummary.summary).not.toContain(langfuseSecret.slice(0, 6));
    expect(resultSummary.summary).toContain("[redacted]");
  });
});

describe("summarizeToolResult", () => {
  it("detects error responses from error fields, success=false, and Error: prefix strings", () => {
    expect(summarizeToolResult({ error: "Invalid UUID" })).toEqual({
      status: "error",
      summary: "Invalid UUID",
    });
    expect(summarizeToolResult({ success: false, message: "Permission denied" })).toEqual({
      status: "error",
      summary: "Permission denied",
    });
    expect(summarizeToolResult({ result: "Error: Task title cannot be empty" })).toEqual({
      status: "error",
      summary: "Error: Task title cannot be empty",
    });
    expect(summarizeToolResult({ output: JSON.stringify({ error: "DB timeout" }) })).toEqual({
      status: "error",
      summary: "DB timeout",
    });
  });

  it("summarizes entity objects, arrays, statistics, tags, and plain strings concisely", () => {
    const entity = summarizeToolResult({
      result: JSON.stringify({
        id: "g-1",
        title: "Run 5k",
        status: "active",
        category: "fitness",
        milestones: [{ completed: true }, { completed: false }],
      }),
    });
    expect(entity.status).toBe("ok");
    expect(entity.summary).toBe('"Run 5k" (active, fitness, 1/2 milestones)');

    const list = summarizeToolResult({
      result: JSON.stringify([
        { id: "t-1", title: "Buy milk" },
        { id: "t-2", title: "Pay rent" },
        { id: "t-3", title: "Call dentist" },
      ]),
    });
    expect(list.status).toBe("ok");
    expect(list.summary).toBe('3 items ("Buy milk", "Pay rent", +1 more)');

    const stats = summarizeToolResult({
      result: JSON.stringify({ total: 10, completionRate: 60 }),
    });
    expect(stats).toEqual({ status: "ok", summary: "total=10, completionRate=60%" });

    const tags = summarizeToolResult({
      result: JSON.stringify({ tags: ["work", "home"], count: 2 }),
    });
    expect(tags).toEqual({ status: "ok", summary: "2 tags (work, home)" });

    const plain = summarizeToolResult({ result: "No tasks found in the system" });
    expect(plain).toEqual({ status: "ok", summary: "No tasks found in the system" });
  });
});

describe("AgentTraceTracker", () => {
  it("tracks delegation, ignores transfer_to_agent in tools[], records tool spans, and clones snapshots", () => {
    const endSpan = vi.fn();
    const span = vi.fn().mockReturnValue({ end: endSpan });
    const tracker = new AgentTraceTracker({ isFollowUp: true, langfuseTrace: { span } });

    const transferEvent = createEvent({
      author: "RouterAgent",
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              id: "tr-1",
              name: "transfer_to_agent",
              args: { agent_name: "TaskAgent" },
            },
          },
        ],
      },
    });
    expect(tracker.processEvent(transferEvent)).toBe(true);
    expect(tracker.routedAgent).toBe("TaskAgent");

    const callEvent = createEvent({
      author: "TaskAgent",
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              id: "fc-1",
              name: "create_other_note",
              args: { title: "Follow up", content: "Details" },
            },
          },
        ],
      },
    });
    expect(tracker.processEvent(callEvent)).toBe(true);
    const runningSnap = tracker.snapshot();
    expect(runningSnap.tools).toHaveLength(1);
    expect(runningSnap.tools[0].status).toBe("running");
    expect(runningSnap.tools[0].crossDomain).toBe(true);
    expect(runningSnap.crossDomain).toBe(true);
    expect(runningSnap.isFollowUp).toBe(true);
    expect(runningSnap.rationale).toBe(
      "Delegated to TaskAgent via RouterAgent with cross-domain note collaboration",
    );

    const responseEvent = createEvent({
      author: "TaskAgent",
      content: {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "fc-1",
              name: "create_other_note",
              response: {
                result: JSON.stringify({ id: "n-1", title: "Follow up", category: "general" }),
              },
            },
          },
        ],
      },
    });
    expect(tracker.processEvent(responseEvent)).toBe(true);
    const finalSnap = tracker.finalize();

    // Prior snapshot remains immutable
    expect(runningSnap.tools[0].status).toBe("running");
    expect(finalSnap.tools[0].status).toBe("ok");
    expect(finalSnap.tools[0].durationMs).toBeGreaterThanOrEqual(1);
    expect(finalSnap.tools[0].resultSummary).toContain("Follow up");
    expect(span).toHaveBeenCalledTimes(1);
    expect(endSpan).toHaveBeenCalledTimes(1);
  });

  it("matches parallel un-IDed calls to the same tool in FIFO order", () => {
    const tracker = new AgentTraceTracker();

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [
            { functionCall: { name: "create_task", args: { title: "First task" } } },
            { functionCall: { name: "create_task", args: { title: "Second task" } } },
          ],
        },
      }),
    );

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                name: "create_task",
                response: { result: JSON.stringify({ id: "t-1", title: "First task" }) },
              },
            },
          ],
        },
      }),
    );

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                name: "create_task",
                response: { result: JSON.stringify({ id: "t-2", title: "Second task" }) },
              },
            },
          ],
        },
      }),
    );

    const trace = tracker.finalize();
    expect(trace.tools).toHaveLength(2);
    expect(trace.tools[0].argsSummary).toContain("First task");
    expect(trace.tools[0].resultSummary).toContain("First task");
    expect(trace.tools[1].argsSummary).toContain("Second task");
    expect(trace.tools[1].resultSummary).toContain("Second task");
  });

  it("redacts sensitive argument keys in Langfuse child span inputs", () => {
    const endSpan = vi.fn();
    const span = vi.fn().mockReturnValue({ end: endSpan });
    const tracker = new AgentTraceTracker({ langfuseTrace: { span } });
    const fakeLiveKey = ["sk", "live", "secret"].join("-");

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                id: "fc-secret",
                name: "create_task",
                args: { title: "Rotate creds", apiKey: fakeLiveKey, password: "hunter2" },
              },
            },
          ],
        },
      }),
    );

    expect(span).toHaveBeenCalledTimes(1);
    const spanCall = span.mock.calls[0][0] as { name: string; input: string };
    expect(spanCall.name).toBe("tool:create_task");
    expect(spanCall.input).toContain('title="Rotate creds"');
    expect(spanCall.input).toContain("apiKey=[redacted]");
    expect(spanCall.input).toContain("password=[redacted]");
    expect(spanCall.input).not.toContain(fakeLiveKey);
    expect(spanCall.input).not.toContain("hunter2");
  });

  it("settles unfinished running tools to error on finalize and closes open Langfuse spans", () => {
    const endSpan = vi.fn();
    const span = vi.fn().mockReturnValue({ end: endSpan });
    const tracker = new AgentTraceTracker({ langfuseTrace: { span } });

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [{ functionCall: { id: "fc-dangling", name: "list_tasks", args: {} } }],
        },
      }),
    );

    const trace = tracker.finalize();
    expect(trace.tools).toHaveLength(1);
    expect(trace.tools[0].status).toBe("error");
    expect(trace.tools[0].resultSummary).toBe("Stream finished before tool response arrived");
    expect(trace.tools[0].durationMs).toBeGreaterThanOrEqual(1);
    expect(endSpan).toHaveBeenCalledWith(expect.objectContaining({ level: "WARNING" }));
  });

  it("redacts credential-shaped values when aborting open Langfuse spans", () => {
    const endSpan = vi.fn();
    const span = vi.fn().mockReturnValue({ end: endSpan });
    const tracker = new AgentTraceTracker({ langfuseTrace: { span } });

    tracker.processEvent(
      createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [{ functionCall: { id: "fc-abort", name: "list_tasks", args: {} } }],
        },
      }),
    );

    const fakeGeminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const fakeBearer = ["Bearer ", "eyJ", "hbGciOiJ.sig"].join("");

    tracker.abort(new Error(`Upstream rejected ${fakeGeminiKey} and ${fakeBearer}`));

    expect(endSpan).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "ERROR",
        output: { error: "Upstream rejected [redacted] and [redacted]" },
      }),
    );
  });
});
