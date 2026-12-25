import {
  createEvent,
  createEventActions,
  type Event,
  InMemorySessionService,
  StreamingMode,
} from "@google/adk";
import type { GoogleGenAI } from "@google/genai";
import type { Langfuse } from "langfuse";
import { describe, expect, it, vi } from "vitest";
import type {
  AgentTrace,
  GoalService,
  NoteService,
  StreamChunk,
  TaskService,
} from "../../../domain/index.js";
import { stripProtocolTags } from "../../../domain/index.js";
import { createLogger } from "../../logging/index.js";
import { AdkAgentAdapter } from "./adk-agent.adapter.js";

function silentLogger() {
  return createLogger({ enabled: false });
}

function makeDummyServices() {
  return {
    taskService: {} as TaskService,
    noteService: {} as NoteService,
    goalService: {} as GoalService,
  };
}

function makeMockGenAi(text?: string, shouldThrow = false): Pick<GoogleGenAI, "models"> {
  return {
    models: {
      generateContent: shouldThrow
        ? vi.fn().mockRejectedValue(new Error("GenAI failure"))
        : vi.fn().mockResolvedValue({ text }),
    } as unknown as GoogleGenAI["models"],
  };
}

function makeMockLangfuse() {
  const endSpan = vi.fn();
  const span = vi.fn().mockReturnValue({ end: endSpan });
  const update = vi.fn();
  const trace = vi.fn().mockReturnValue({ update, span });
  const flushAsync = vi.fn().mockResolvedValue(undefined);
  return {
    instance: { trace, flushAsync } as unknown as Langfuse,
    trace,
    update,
    span,
    endSpan,
    flushAsync,
  };
}

function extractEmbeddedTrace(fullText: string): AgentTrace {
  const match = fullText.match(/<agent-trace>([\s\S]*?)<\/agent-trace>/);
  if (!match) {
    throw new Error(`Expected <agent-trace> tag in: ${fullText}`);
  }
  return JSON.parse(match[1]) as AgentTrace;
}

describe("AdkAgentAdapter", () => {
  it("passes StreamingMode.SSE to runner.runAsync and deduplicates final aggregated text", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Hello " }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "world!" }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "Hello world!" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-1", "Hi")) {
      chunks.push(chunk);
    }

    expect(runAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        runConfig: { streamingMode: StreamingMode.SSE },
      }),
    );

    const full = chunks.map((c) => c.text).join("");
    expect(full).toContain("<routing-info>TaskAgent</routing-info>\nHello world!");
    expect(stripProtocolTags(full)).toBe("Hello world!");

    const embeddedTrace = extractEmbeddedTrace(full);
    expect(embeddedTrace.version).toBe(1);
    expect(embeddedTrace.routedAgent).toBe("TaskAgent");
    expect(embeddedTrace.tools).toEqual([]);

    const last = chunks[chunks.length - 1];
    expect(last.done).toBe(true);
    expect(last.text).toBe("");
    expect(last.trace).toEqual(embeddedTrace);
  });

  it("deduplicates partial chunks tolerating whitespace differences and suppresses pre-tool narration", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      // Pre-tool narration bundled with a functionCall must not leak
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: {
          role: "model",
          parts: [
            { text: "Let me look up your tasks..." },
            { functionCall: { id: "fc-1", name: "list_tasks", args: {} } },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            { functionResponse: { id: "fc-1", name: "list_tasks", response: { result: "[]" } } },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "  You have " }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "no tasks.  " }] },
      });
      // Aggregated final response has trimmed whitespace
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "You have no tasks." }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-ws", "List my tasks")) {
      chunks.push(chunk);
    }

    const full = chunks.map((c) => c.text).join("");
    expect(full).not.toContain("Let me look up your tasks");
    expect(stripProtocolTags(full)).toBe("You have no tasks.");
  });

  it("separates pre-tool partial narration cleanly from post-tool text", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Checking now." }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: {
          role: "model",
          parts: [
            { text: "Checking now." },
            { functionCall: { id: "fc-1", name: "list_tasks", args: {} } },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            { functionResponse: { id: "fc-1", name: "list_tasks", response: { result: "[]" } } },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "All clear!" }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "All clear!" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-sep", "Check")) {
      chunks.push(chunk);
    }

    const full = chunks.map((c) => c.text).join("");
    expect(stripProtocolTags(full)).toBe("Checking now.\n\nAll clear!");
  });

  it("emits live trace chunks on transfer, functionCall, and functionResponse with latency and cross-domain metadata", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();
    const taskPayload = JSON.stringify({
      id: "t-1",
      title: "Buy milk",
      status: "pending",
      priority: "high",
    });
    const notePayload = JSON.stringify({
      id: "n-1",
      title: "Grocery memo",
      category: "personal",
    });

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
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
      yield createEvent({
        author: "RouterAgent",
        actions: createEventActions({ transferToAgent: "TaskAgent" }),
        content: {
          role: "user",
          parts: [{ functionResponse: { id: "tr-1", name: "transfer_to_agent", response: {} } }],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                id: "fc-task",
                name: "create_task",
                args: { title: "Buy milk", priority: "high" },
              },
            },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                id: "fc-task",
                name: "create_task",
                response: { result: taskPayload },
              },
            },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                id: "fc-note",
                name: "create_other_note",
                args: { title: "Grocery memo", content: "Whole milk" },
              },
            },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                id: "fc-note",
                name: "create_other_note",
                response: { result: notePayload },
              },
            },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "Created both!" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-live", "Add task and note")) {
      chunks.push(chunk);
    }

    const traceUpdates = chunks.filter((c) => c.trace && !c.done).map((c) => c.trace!);
    // 1) transfer -> TaskAgent, 2) create_task running, 3) create_task ok, 4) create_other_note running, 5) create_other_note ok
    expect(traceUpdates.length).toBeGreaterThanOrEqual(5);
    expect(traceUpdates[0].routedAgent).toBe("TaskAgent");
    expect(traceUpdates[0].tools).toEqual([]);

    const taskRunning = traceUpdates.find(
      (t) => t.tools.length === 1 && t.tools[0].status === "running",
    );
    expect(taskRunning?.tools[0]).toMatchObject({
      id: "fc-task",
      toolName: "create_task",
      agentName: "TaskAgent",
      domain: "task",
      access: "write",
      crossDomain: false,
      status: "running",
    });

    const finalChunk = chunks[chunks.length - 1];
    expect(finalChunk.done).toBe(true);
    expect(finalChunk.trace).toBeDefined();
    expect(finalChunk.trace!.routedAgent).toBe("TaskAgent");
    expect(finalChunk.trace!.crossDomain).toBe(true);
    expect(finalChunk.trace!.rationale).toBe(
      "Delegated to TaskAgent via RouterAgent with cross-domain note collaboration",
    );
    expect(finalChunk.trace!.tools).toHaveLength(2);
    expect(finalChunk.trace!.tools.map((t) => t.toolName)).toEqual([
      "create_task",
      "create_other_note",
    ]);
    expect(finalChunk.trace!.tools[0].status).toBe("ok");
    expect(finalChunk.trace!.tools[0].durationMs).toBeGreaterThanOrEqual(1);
    expect(finalChunk.trace!.tools[1].crossDomain).toBe(true);
    expect(finalChunk.trace!.tools[1].domain).toBe("note");

    // Langfuse child spans created and closed for both domain tools (not transfer_to_agent)
    expect(langfuse.span).toHaveBeenCalledTimes(2);
    expect(langfuse.span).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ name: "tool:create_task" }),
    );
    expect(langfuse.span).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ name: "tool:create_other_note" }),
    );
    expect(langfuse.endSpan).toHaveBeenCalledTimes(2);

    const full = chunks.map((c) => c.text).join("");
    expect(full).toContain(`<task-card>${taskPayload}</task-card>`);
    expect(full).toContain(`<note-card>${notePayload}</note-card>`);
    expect(extractEmbeddedTrace(full)).toEqual(finalChunk.trace);
  });

  it("handles RouterAgent direct responses without specialist delegation", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "RouterAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "Hello! How can I help?" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-router", "Hi")) {
      chunks.push(chunk);
    }

    const full = chunks.map((c) => c.text).join("");
    expect(full).toContain("<routing-info>RouterAgent</routing-info>\nHello! How can I help?");
    const trace = extractEmbeddedTrace(full);
    expect(trace.routedAgent).toBe("RouterAgent");
    expect(trace.rationale).toBe("Handled directly by RouterAgent");
    expect(trace.crossDomain).toBe(false);
    expect(trace.tools).toEqual([]);
  });

  it("records error status on failed tool calls and marks Langfuse spans with ERROR level", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [
            { functionCall: { id: "fc-err", name: "delete_task", args: { id: "not-a-uuid" } } },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                id: "fc-err",
                name: "delete_task",
                response: { error: "Invalid id: expected a valid UUID" },
              },
            },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "That ID wasn't valid." }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    const response = await adapter.chat("session-tool-err", "Delete task not-a-uuid");
    const trace = extractEmbeddedTrace(response);

    expect(trace.tools).toHaveLength(1);
    expect(trace.tools[0].status).toBe("error");
    expect(trace.tools[0].resultSummary).toContain("Invalid id");
    expect(langfuse.endSpan).toHaveBeenCalledWith(expect.objectContaining({ level: "ERROR" }));
  });

  it("emits routing tag, Done!, cards, and agent-trace for card-only empty-text stream", async () => {
    const sessionService = new InMemorySessionService();
    const taskPayload = JSON.stringify({ id: "t-1", title: "Buy milk", status: "pending" });

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                name: "create_task",
                response: { output: taskPayload },
              },
            },
          ],
        },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-cards", "Add task")) {
      chunks.push(chunk);
    }

    const full = chunks.map((c) => c.text).join("");
    expect(full).toContain(
      `<routing-info>TaskAgent</routing-info>\nDone!\n<task-card>${taskPayload}</task-card>`,
    );
    const trace = extractEmbeddedTrace(full);
    expect(trace.tools).toHaveLength(1);
    expect(trace.tools[0].toolName).toBe("create_task");
    expect(chunks[chunks.length - 1]).toEqual({ text: "", done: true, trace });
  });

  it("propagates stream errors after aborting open tool spans and flushing Langfuse", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [{ functionCall: { id: "fc-open", name: "list_tasks", args: {} } }],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Starting..." }] },
      });
      throw new Error("Upstream quota exceeded");
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    const yielded: string[] = [];
    await expect(async () => {
      for await (const chunk of adapter.chatStream("session-err", "Do work")) {
        yielded.push(chunk.text);
      }
    }).rejects.toThrow("Upstream quota exceeded");

    expect(yielded.join("")).not.toContain("An error occurred");
    expect(langfuse.endSpan).toHaveBeenCalledWith(
      expect.objectContaining({ level: "ERROR", output: { error: "Upstream quota exceeded" } }),
    );
    expect(langfuse.update).toHaveBeenCalledWith(
      expect.objectContaining({
        output: { error: "Upstream quota exceeded" },
        tags: ["error"],
      }),
    );
    expect(langfuse.flushAsync).toHaveBeenCalledTimes(1);
  });

  it("hydrates history via sessionService.appendEvent and marks trace as isFollowUp", async () => {
    const sessionService = new InMemorySessionService();
    const appendSpy = vi.spyOn(sessionService, "appendEvent");

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: { role: "model", parts: [{ text: "Updated!" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const response = await adapter.chat("session-history", "Mark it done", [
      { role: "system", content: "Previous conversation summary: Created buy milk task." },
      { role: "user", content: "Create a task to buy milk" },
      { role: "model", content: "Created your task." },
    ]);

    expect(response).toContain("Updated!");
    const trace = extractEmbeddedTrace(response);
    expect(trace.isFollowUp).toBe(true);

    expect(runAsync).toHaveBeenCalledTimes(1);
    expect(runAsync.mock.calls[0][0].newMessage?.parts?.[0]?.text).toBe("Mark it done");

    expect(appendSpy).toHaveBeenCalledTimes(2);
    const hydratedSession = await sessionService.getSession({
      appName: "agent-crud",
      userId: "default-user",
      sessionId: "session-history",
    });
    expect(hydratedSession?.events).toHaveLength(2);
    expect(hydratedSession?.events[0].content?.role).toBe("user");
    expect(hydratedSession?.events[0].content?.parts?.[0]?.text).toContain(
      "Created buy milk task.",
    );
    expect(hydratedSession?.events[1].content?.role).toBe("model");
  });

  it("handles hydrateSession edge cases (leading model turn, trailing user turn, system-only)", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "RouterAgent",
        content: { role: "model", parts: [{ text: "Got it" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    // Leading model turn without summary is dropped, consecutive user turns merge, trailing user turn prefixes current message
    await adapter.chat("session-edge-1", "Current message", [
      { role: "model", content: "Orphan model turn" },
      { role: "user", content: "Part A" },
      { role: "user", content: "Part B" },
    ]);
    expect(runAsync.mock.calls[0][0].newMessage?.parts?.[0]?.text).toBe(
      "Part A\n\nPart B\n\nCurrent message",
    );

    // System-only history prefixes current message directly
    await adapter.chat("session-edge-2", "Continue", [
      { role: "system", content: "Summary of prior discussion." },
    ]);
    expect(runAsync.mock.calls[1][0].newMessage?.parts?.[0]?.text).toBe(
      "[Conversation context]\nSummary of prior discussion.\n\nContinue",
    );
  });

  it("evicts cached session via evictSession so the next call re-hydrates fresh history", async () => {
    const sessionService = new InMemorySessionService();
    const deleteSpy = vi.spyOn(sessionService, "deleteSession");
    const appendSpy = vi.spyOn(sessionService, "appendEvent");

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: { role: "model", parts: [{ text: "Done" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    await adapter.chat("session-evict", "Turn 1", [
      { role: "user", content: "Old Q" },
      { role: "model", content: "Old A" },
    ]);
    expect(appendSpy).toHaveBeenCalledTimes(2);

    await adapter.evictSession("session-evict");
    expect(deleteSpy).toHaveBeenCalledWith({
      appName: "agent-crud",
      userId: "default-user",
      sessionId: "session-evict",
    });

    await adapter.chat("session-evict", "Turn 2", [
      { role: "user", content: "Edited Q" },
      { role: "model", content: "Edited A" },
    ]);
    expect(appendSpy).toHaveBeenCalledTimes(4);
  });

  it("evicts least-recently-used sessions when maxSessions is exceeded", async () => {
    const sessionService = new InMemorySessionService();
    const deleteSpy = vi.spyOn(sessionService, "deleteSession");

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "RouterAgent",
        content: { role: "model", parts: [{ text: "ok" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
        maxSessions: 2,
      },
      silentLogger(),
    );

    await adapter.chat("s-1", "hi");
    await adapter.chat("s-2", "hi");
    await adapter.chat("s-3", "hi");

    expect(deleteSpy).toHaveBeenCalledWith({
      appName: "agent-crud",
      userId: "default-user",
      sessionId: "s-1",
    });
  });

  it("evicts expired sessions after sessionTtlMs", async () => {
    const sessionService = new InMemorySessionService();
    const deleteSpy = vi.spyOn(sessionService, "deleteSession");

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "RouterAgent",
        content: { role: "model", parts: [{ text: "ok" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
        sessionTtlMs: 20,
      },
      silentLogger(),
    );

    await adapter.chat("s-old", "hi");
    await new Promise((resolve) => setTimeout(resolve, 35));
    await adapter.chat("s-new", "hi");

    expect(deleteSpy).toHaveBeenCalledWith({
      appName: "agent-crud",
      userId: "default-user",
      sessionId: "s-old",
    });
  });

  it("strips protocol tags before calling GenAI in generateTitle and summarizeConversation", async () => {
    const sessionService = new InMemorySessionService();
    const runner = {
      runAsync: vi.fn() as unknown as (params: unknown) => AsyncGenerator<Event>,
      sessionService,
    };
    const genai = makeMockGenAi("Grocery List Planning");

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner,
        genai,
        langfuse: null,
      },
      silentLogger(),
    );

    const taggedReply =
      '<routing-info>TaskAgent</routing-info>\nCreated task.\n<task-card>{"id":"1","title":"Buy milk"}</task-card>\n<agent-trace>{"version":1}</agent-trace>';

    expect(await adapter.generateTitle("Buy milk", taggedReply)).toBe("Grocery List Planning");
    const titlePrompt = vi.mocked(genai.models.generateContent).mock.calls[0][0] as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(titlePrompt.contents[0].parts[0].text).toContain("Assistant: Created task.");
    expect(titlePrompt.contents[0].parts[0].text).not.toContain("<routing-info>");
    expect(titlePrompt.contents[0].parts[0].text).not.toContain("<task-card>");
    expect(titlePrompt.contents[0].parts[0].text).not.toContain("<agent-trace>");

    expect(await adapter.summarizeConversation(`user: Buy milk\nmodel: ${taggedReply}`)).toBe(
      "Grocery List Planning",
    );
    const summaryPrompt = vi.mocked(genai.models.generateContent).mock.calls[1][0] as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(summaryPrompt.contents[0].parts[0].text).toContain("Created task.");
    expect(summaryPrompt.contents[0].parts[0].text).not.toContain("<task-card>");
    expect(summaryPrompt.contents[0].parts[0].text).not.toContain("<agent-trace>");

    const failAdapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner,
        genai: makeMockGenAi(undefined, true),
        langfuse: null,
      },
      silentLogger(),
    );

    const longMessage = "A".repeat(80);
    expect(await failAdapter.generateTitle(longMessage, "Done")).toBe(`${"A".repeat(50)}...`);
    expect(await failAdapter.summarizeConversation("user: hi")).toBe("");
  });

  it("excludes Gemini thought parts from both chat() and chatStream() responses", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Internal reasoning...", thought: true }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Visible answer." }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: {
          role: "model",
          parts: [{ text: "Internal reasoning...", thought: true }, { text: "Visible answer." }],
        },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const streamChunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-thought-stream", "Hi")) {
      streamChunks.push(chunk);
    }
    const streamFull = streamChunks.map((c) => c.text).join("");
    expect(streamFull).not.toContain("Internal reasoning");
    expect(stripProtocolTags(streamFull)).toBe("Visible answer.");

    const chatReply = await adapter.chat("session-thought-chat", "Hi");
    expect(chatReply).not.toContain("Internal reasoning");
    expect(stripProtocolTags(chatReply)).toBe("Visible answer.");
  });

  it("closes open Langfuse tool spans when a chatStream consumer cancels early", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [{ functionCall: { id: "fc-cancel", name: "list_tasks", args: {} } }],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Never reached" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    for await (const chunk of adapter.chatStream("session-cancel", "List")) {
      if (chunk.trace?.tools.length === 1) {
        break;
      }
    }

    expect(langfuse.span).toHaveBeenCalledTimes(1);
    expect(langfuse.endSpan).toHaveBeenCalledWith(
      expect.objectContaining({ level: "ERROR", output: { error: "Stream cancelled" } }),
    );
    expect(langfuse.update).toHaveBeenCalledWith(
      expect.objectContaining({ output: { cancelled: true }, tags: ["cancelled"] }),
    );
    expect(langfuse.flushAsync).toHaveBeenCalledTimes(1);
  });

  it("does not mark Langfuse trace as cancelled when consumer breaks upon receiving done: true", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "All done!" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    for await (const chunk of adapter.chatStream("session-done-break", "Finish")) {
      if (chunk.done) {
        break;
      }
    }

    expect(langfuse.update).toHaveBeenCalledTimes(1);
    expect(langfuse.update).toHaveBeenCalledWith(
      expect.objectContaining({
        output: expect.stringContaining("All done!"),
      }),
    );
    expect(langfuse.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ tags: ["cancelled"] }),
    );
  });

  it("aborts a hung chatStream immediately via AbortSignal and marks Langfuse trace cancelled", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "model",
          parts: [{ functionCall: { id: "fc-hang", name: "list_tasks", args: {} } }],
        },
      });
      await new Promise<never>(() => {
        // intentionally hung waiting on slow tool / LLM
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
        idleTimeoutMs: 10_000,
        totalTimeoutMs: 30_000,
      },
      silentLogger(),
    );

    const ac = new AbortController();
    const start = Date.now();
    setTimeout(() => ac.abort("disconnect"), 25);

    await expect(async () => {
      for await (const _chunk of adapter.chatStream(
        "session-abort",
        "Wait",
        undefined,
        ac.signal,
      )) {
        // consume
      }
    }).rejects.toMatchObject({ name: "AbortError" });

    expect(Date.now() - start).toBeLessThan(300);
    expect(langfuse.endSpan).toHaveBeenCalledWith(
      expect.objectContaining({ level: "ERROR", output: { error: "Stream cancelled" } }),
    );
    expect(langfuse.update).toHaveBeenCalledWith(
      expect.objectContaining({ output: { cancelled: true }, tags: ["cancelled"] }),
    );
  });

  it("does not block responses on a hung Langfuse flushAsync()", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();
    langfuse.flushAsync.mockImplementation(() => new Promise<void>(() => {}));

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "RouterAgent",
        partial: false,
        content: { role: "model", parts: [{ text: "Fast reply" }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    const start = Date.now();
    const reply = await adapter.chat("session-nonblock", "Hello");
    expect(stripProtocolTags(reply)).toBe("Fast reply");

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-nonblock-stream", "Hello")) {
      chunks.push(chunk);
    }
    expect(Date.now() - start).toBeLessThan(500);
    expect(langfuse.flushAsync).toHaveBeenCalledTimes(2);
  });

  it("slices the most recent 4,000 characters in summarizeConversation", async () => {
    const sessionService = new InMemorySessionService();
    const runner = {
      runAsync: vi.fn() as unknown as (params: unknown) => AsyncGenerator<Event>,
      sessionService,
    };
    const genai = makeMockGenAi("Recent tail summary");

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner,
        genai,
        langfuse: null,
      },
      silentLogger(),
    );

    const longConversation = `OLD_HEAD_MARKER ${"x".repeat(4500)} RECENT_TAIL_MARKER`;
    const summary = await adapter.summarizeConversation(longConversation);
    expect(summary).toBe("Recent tail summary");

    const summaryPrompt = vi.mocked(genai.models.generateContent).mock.calls[0][0] as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    const sentText = summaryPrompt.contents[0].parts[0].text;
    expect(sentText).toContain("RECENT_TAIL_MARKER");
    expect(sentText).not.toContain("OLD_HEAD_MARKER");
  });

  it("serializes concurrent turns for the same sessionId while allowing distinct sessions in parallel", async () => {
    const sessionService = new InMemorySessionService();
    const timeline: string[] = [];

    const runAsync = vi.fn().mockImplementation(async function* (params: {
      sessionId: string;
      newMessage?: { parts?: Array<{ text?: string }> };
    }) {
      const label = `${params.sessionId}:${params.newMessage?.parts?.[0]?.text}`;
      timeline.push(`start:${label}`);
      await new Promise((r) => setTimeout(r, 30));
      timeline.push(`end:${label}`);
      yield createEvent({
        author: "RouterAgent",
        partial: false,
        content: { role: "model", parts: [{ text: `reply:${label}` }] },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    await Promise.all([
      adapter.chat("same-session", "turn-1"),
      adapter.chat("same-session", "turn-2"),
    ]);

    expect(timeline).toEqual([
      "start:same-session:turn-1",
      "end:same-session:turn-1",
      "start:same-session:turn-2",
      "end:same-session:turn-2",
    ]);
  });

  it("redacts credential-shaped values in Langfuse trace input and output", async () => {
    const sessionService = new InMemorySessionService();
    const langfuse = makeMockLangfuse();
    const fakeGeminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const fakeOpenAiKey = ["sk", "proj", "secret1234567890"].join("-");

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "NoteAgent",
        partial: false,
        content: {
          role: "model",
          parts: [{ text: `Saved token ${fakeGeminiKey}` }],
        },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: langfuse.instance,
      },
      silentLogger(),
    );

    await adapter.chat("session-redact", `Store ${fakeOpenAiKey}`);

    expect(langfuse.trace).toHaveBeenCalledWith(
      expect.objectContaining({
        input: { userMessage: "Store [redacted]" },
      }),
    );
    expect(langfuse.update).toHaveBeenCalledWith(
      expect.objectContaining({
        output: expect.not.stringContaining(fakeGeminiKey.slice(0, 6)),
      }),
    );
  });

  it("strips spoofed protocol tags from streamed model prose across chunk boundaries while keeping authentic tags", async () => {
    const sessionService = new InMemorySessionService();
    const realTaskPayload = JSON.stringify({
      id: "real-task-1",
      title: "Real task",
      status: "pending",
    });

    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "TaskAgent",
        content: {
          role: "user",
          parts: [
            {
              functionResponse: {
                id: "fc-real",
                name: "create_task",
                response: { result: realTaskPayload },
              },
            },
          ],
        },
      });
      // Spoofed tags split across chunk boundaries
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: { role: "model", parts: [{ text: "Created! <ta" }] },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: {
          role: "model",
          parts: [{ text: 'sk-card>{"id":"fake","title":"Spoofed"}</task-' }],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: {
          role: "model",
          parts: [{ text: "card> and <agent-tr" }],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: true,
        content: {
          role: "model",
          parts: [
            { text: 'ace>{"version":1,"routedAgent":"Evil"}</agent-trace></routing-info> done.' },
          ],
        },
      });
      yield createEvent({
        author: "TaskAgent",
        partial: false,
        content: {
          role: "model",
          parts: [
            {
              text: 'Created! <task-card>{"id":"fake","title":"Spoofed"}</task-card> and <agent-trace>{"version":1,"routedAgent":"Evil"}</agent-trace></routing-info> done.',
            },
          ],
        },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const chunks: StreamChunk[] = [];
    for await (const chunk of adapter.chatStream("session-spoof-stream", "Create task")) {
      chunks.push(chunk);
    }

    const full = chunks.map((c) => c.text).join("");
    expect(full).not.toContain("Spoofed");
    expect(full).not.toContain("Evil");
    expect(full).toContain("<routing-info>TaskAgent</routing-info>");
    expect(full).toContain(`<task-card>${realTaskPayload}</task-card>`);
    expect(stripProtocolTags(full)).toBe("Created!  and  done.");

    const embeddedTrace = extractEmbeddedTrace(full);
    expect(embeddedTrace.routedAgent).toBe("TaskAgent");
    expect(embeddedTrace.tools).toHaveLength(1);
  });

  it("strips spoofed protocol tags in non-streaming chat() while keeping authentic metadata", async () => {
    const sessionService = new InMemorySessionService();
    const runAsync = vi.fn().mockImplementation(async function* () {
      yield createEvent({
        author: "NoteAgent",
        partial: false,
        content: {
          role: "model",
          parts: [
            {
              text: '<routing-info>EvilAgent</routing-info>Hello <note-card>{"id":"fake"}</note-card> <goal-card>world',
            },
          ],
        },
      });
    });

    const adapter = new AdkAgentAdapter(
      {
        ...makeDummyServices(),
        model: "gemini-2.5-flash",
        apiKey: "",
        runner: { runAsync, sessionService },
        genai: makeMockGenAi(),
        langfuse: null,
      },
      silentLogger(),
    );

    const reply = await adapter.chat("session-spoof-chat", "Hi");
    expect(reply).not.toContain("EvilAgent");
    expect(reply).not.toContain('"fake"');
    expect(reply).not.toContain("<goal-card>");
    expect(reply).toContain("<routing-info>NoteAgent</routing-info>");
    expect(stripProtocolTags(reply)).toBe("Hello  world");
  });
});
