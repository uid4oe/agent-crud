import { createTRPCClient } from "@trpc/client";
import type { AppRouter } from "backend";
import { describe, expect, it } from "vitest";
import { extractAgentTrace } from "../lib/message-parser";
import { createLazyDemoLink, resolveWebSocketUrl } from "../lib/trpc";
import type { AgentTrace } from "../types";
import { preloadDemoAgentEngine } from "./agent-engine/loader";
import { createDemoLink, type DemoStreamChunk } from "./demo-link";
import { createDemoStore } from "./demo-store";

describe("createDemoLink", () => {
  it("resolves queries and mutations against DemoStore with zero network calls", async () => {
    const store = createDemoStore({ storage: null });
    const client = createTRPCClient<AppRouter>({
      links: [createDemoLink({ store, chunkDelayMs: 0 })],
    });

    const initialTasks = await client.task.list.query();
    expect(initialTasks.total).toBeGreaterThanOrEqual(8);

    const createdTask = await client.task.create.mutate({
      title: "Verify offline tRPC link",
      priority: "high",
      tags: ["sandbox"],
    });
    expect(createdTask.title).toBe("Verify offline tRPC link");

    const fetched = await client.task.getById.query({ id: createdTask.id });
    expect(fetched?.id).toBe(createdTask.id);

    const clearedTask = await client.task.update.mutate({
      id: createdTask.id,
      description: null,
    });
    expect(clearedTask.description).toBeNull();

    const bulkResult = await client.task.bulkUpdate.mutate({
      ids: [createdTask.id],
      status: "in_progress",
      dueDate: "2026-07-01T00:00:00.000Z",
      tags: ["verified"],
    });
    expect(bulkResult.count).toBe(1);
    const afterBulk = await client.task.getById.query({ id: createdTask.id });
    expect(afterBulk?.dueDate).toBe("2026-07-01T00:00:00.000Z");
    expect(afterBulk?.tags).toEqual(["verified"]);

    const note = await client.note.create.mutate({
      title: "Demo Link Note",
      content: "Works offline",
      category: "reference",
      tags: ["offline"],
    });
    expect(await client.note.getAllTags.query()).toContain("offline");
    expect(note.category).toBe("reference");

    const goals = await client.goal.list.query();
    const firstGoal = goals.data[0];
    const firstMilestone = firstGoal.milestones[0];
    const toggled = await client.goal.toggleMilestone.mutate({
      goalId: firstGoal.id,
      milestoneId: firstMilestone.id,
    });
    expect(toggled.milestones[0].completed).toBe(!firstMilestone.completed);

    const conv = await client.agent.createConversation.mutate({ title: "Link test" });
    const chatRes = await client.agent.chat.mutate({
      conversationId: conv.id,
      message: "List all my tasks",
    });
    expect(chatRes.message).toContain("<routing-info>TaskAgent</routing-info>");
    expect(extractAgentTrace(chatRes.message)?.tools[0]?.toolName).toBe("list_tasks");
  });

  it("streams progressive trace updates (running -> ok), prose chunks, done: true, and persists <agent-trace>", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 0 });
    const opLink = linkFactory({});

    const conv = store.createConversation();
    const events: Array<{ type: string; done?: boolean; text?: string; trace?: AgentTrace }> = [];
    let completed = false;

    await new Promise<void>((resolve, reject) => {
      const obs = opLink({
        op: {
          id: 1,
          type: "subscription",
          path: "agent.chatStream",
          input: {
            conversationId: conv.id,
            message: 'Create a task called "Stream test task"',
          },
          context: {},
          signal: undefined,
        },
        next: () => {
          throw new Error("Terminating link should not call next");
        },
      });

      obs.subscribe({
        next(envelope) {
          const res = envelope.result;
          if (res.type === "data") {
            const payload = res.data as DemoStreamChunk;
            events.push({
              type: "data",
              done: payload.done,
              text: payload.text,
              trace: payload.trace,
            });
          } else if (res.type) {
            events.push({ type: res.type });
          }
        },
        error(err) {
          reject(err);
        },
        complete() {
          completed = true;
          resolve();
        },
      });
    });

    expect(completed).toBe(true);
    expect(events[0].type).toBe("started");
    expect(events[events.length - 1].type).toBe("stopped");

    const dataEvents = events.filter((e) => e.type === "data");
    expect(dataEvents.length).toBeGreaterThanOrEqual(4);
    expect(dataEvents[0].text).toContain("<routing-info>TaskAgent</routing-info>");
    // Progressive Step 1: running tool trace
    expect(dataEvents[0].trace?.routedAgent).toBe("TaskAgent");
    expect(dataEvents[0].trace?.tools[0]?.status).toBe("running");
    expect(dataEvents[0].trace?.tools[0]?.toolName).toBe("create_task");
    // Progressive Step 2: completed tool trace
    expect(dataEvents[1].trace?.tools[0]?.status).toBe("ok");
    expect(dataEvents[1].trace?.tools[0]?.resultSummary).toContain("Stream test task");
    expect(dataEvents[1].trace?.tools[0]?.durationMs).toBeGreaterThan(0);

    // Final chunk
    expect(dataEvents[dataEvents.length - 1].done).toBe(true);
    expect(dataEvents[dataEvents.length - 1].trace?.tools[0]?.status).toBe("ok");

    // Persisted model message contains valid <agent-trace>
    expect(store.searchTasks("Stream test task")).toHaveLength(1);
    const messages = store.getMessages(conv.id);
    expect(messages).toHaveLength(2);
    expect(messages[1].role).toBe("model");
    const persistedTrace = extractAgentTrace(messages[1].content);
    expect(persistedTrace).not.toBeNull();
    expect(persistedTrace?.tools[0]?.toolName).toBe("create_task");
    expect(persistedTrace?.tools[0]?.status).toBe("ok");
  });

  it("cancels in-flight streaming cleanly on immediate unsubscribe without persisting a model reply", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 30 });
    const opLink = linkFactory({});
    const conv = store.createConversation();

    let eventsAfterUnsubscribe = 0;
    let isUnsubscribed = false;

    const sub = opLink({
      op: {
        id: 2,
        type: "subscription",
        path: "agent.chatStream",
        input: {
          conversationId: conv.id,
          message: "List all my tasks",
        },
        context: {},
        signal: undefined,
      },
      next: () => {
        throw new Error("Terminating link should not call next");
      },
    }).subscribe({
      next() {
        if (isUnsubscribed) eventsAfterUnsubscribe++;
      },
    });

    isUnsubscribed = true;
    sub.unsubscribe();

    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(eventsAfterUnsubscribe).toBe(0);
    expect(store.getMessages(conv.id).filter((m) => m.role === "model")).toHaveLength(0);
  });

  it("does NOT persist the unstreamed assistant reply when cancelled mid-stream after partial chunks", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 20 });
    const opLink = linkFactory({});
    const conv = store.createConversation();

    let receivedDataChunks = 0;
    let eventsAfterCancel = 0;
    let cancelled = false;

    await new Promise<void>((resolve) => {
      const sub = opLink({
        op: {
          id: 3,
          type: "subscription",
          path: "agent.chatStream",
          input: {
            conversationId: conv.id,
            message: "List all my tasks",
          },
          context: {},
          signal: undefined,
        },
        next: () => {
          throw new Error("Terminating link should not call next");
        },
      }).subscribe({
        next(envelope) {
          if (cancelled) {
            eventsAfterCancel++;
            return;
          }
          if (envelope.result.type === "data") {
            receivedDataChunks++;
            // Cancel after receiving initial trace + first prose chunk
            if (receivedDataChunks === 3) {
              cancelled = true;
              sub.unsubscribe();
              setTimeout(resolve, 120);
            }
          }
        },
      });
    });

    expect(receivedDataChunks).toBe(3);
    expect(eventsAfterCancel).toBe(0);
    // Assistant message must NOT be persisted when cancelled mid-stream
    expect(store.getMessages(conv.id).filter((m) => m.role === "model")).toHaveLength(0);
  });

  it("synchronously cancels in-flight stream when store.reset() fires mid-stream and never resurrects pre-reset conversations", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 20 });
    const opLink = linkFactory({});
    const preResetConv = store.createConversation("Pre-reset conversation");

    let chunksBeforeReset = 0;
    let eventsAfterReset = 0;
    let didReset = false;
    let completedAfterReset = false;

    await new Promise<void>((resolve) => {
      opLink({
        op: {
          id: 4,
          type: "subscription",
          path: "agent.chatStream",
          input: {
            conversationId: preResetConv.id,
            message: "List all my tasks",
          },
          context: {},
          signal: undefined,
        },
        next: () => {
          throw new Error("Terminating link should not call next");
        },
      }).subscribe({
        next(envelope) {
          if (didReset) {
            eventsAfterReset++;
            return;
          }
          if (envelope.result.type === "data") {
            chunksBeforeReset++;
            if (chunksBeforeReset === 2) {
              didReset = true;
              // Reset store synchronously WITHOUT calling sub.unsubscribe() first
              store.reset();
              setTimeout(resolve, 140);
            }
          }
        },
        complete() {
          if (didReset) {
            completedAfterReset = true;
          }
        },
      });
    });

    expect(chunksBeforeReset).toBe(2);
    expect(eventsAfterReset).toBe(0);
    expect(completedAfterReset).toBe(true);
    // Pre-reset conversation must NOT be resurrected into the freshly seeded store
    expect(store.getConversation(preResetConv.id)).toBeNull();
    expect(store.getMessages(preResetConv.id)).toHaveLength(0);
  });

  it("cancels in-flight stream immediately on mid-stream conversation deletion without resurrecting it", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 20 });
    const opLink = linkFactory({});
    const conv = store.createConversation("To be deleted mid-stream");

    let chunksBeforeDelete = 0;
    let eventsAfterDelete = 0;
    let didDelete = false;
    let completedAfterDelete = false;

    await new Promise<void>((resolve) => {
      opLink({
        op: {
          id: 5,
          type: "subscription",
          path: "agent.chatStream",
          input: {
            conversationId: conv.id,
            message: "List all my tasks",
          },
          context: {},
          signal: undefined,
        },
        next: () => {
          throw new Error("Terminating link should not call next");
        },
      }).subscribe({
        next(envelope) {
          if (didDelete) {
            eventsAfterDelete++;
            return;
          }
          if (envelope.result.type === "data") {
            chunksBeforeDelete++;
            if (chunksBeforeDelete === 2) {
              didDelete = true;
              store.deleteConversation(conv.id);
              setTimeout(resolve, 140);
            }
          }
        },
        complete() {
          if (didDelete) {
            completedAfterDelete = true;
          }
        },
      });
    });

    expect(chunksBeforeDelete).toBe(2);
    expect(eventsAfterDelete).toBe(0);
    expect(completedAfterDelete).toBe(true);
    expect(store.getConversation(conv.id)).toBeNull();
    expect(store.getMessages(conv.id)).toHaveLength(0);
  });

  it("emits an error cleanly without leaked timers when prepareAgentTurn throws for a missing conversation", async () => {
    const store = createDemoStore({ storage: null });
    const linkFactory = createDemoLink({ store, chunkDelayMs: 5 });
    const opLink = linkFactory({});

    const missingId = "99999999-9999-4999-8999-999999999999";
    let receivedError: Error | null = null;
    let dataEvents = 0;

    await new Promise<void>((resolve) => {
      opLink({
        op: {
          id: 6,
          type: "subscription",
          path: "agent.chatStream",
          input: {
            conversationId: missingId,
            message: "List all my tasks",
          },
          context: {},
          signal: undefined,
        },
        next: () => {
          throw new Error("Terminating link should not call next");
        },
      }).subscribe({
        next(envelope) {
          if (envelope.result.type === "data") dataEvents++;
        },
        error(err) {
          receivedError = err;
          resolve();
        },
      });
    });

    expect(dataEvents).toBe(0);
    expect(receivedError).not.toBeNull();
    expect(receivedError!.message).toContain("Conversation not found");
    expect(store.getConversation(missingId)).toBeNull();
  });

  it("surfaces errors cleanly for unknown procedures or missing entities", async () => {
    const store = createDemoStore({ storage: null });
    const client = createTRPCClient<AppRouter>({
      links: [createDemoLink({ store, chunkDelayMs: 0 })],
    });

    await expect(
      client.task.update.mutate({
        id: "99999999-9999-4999-8999-999999999999",
        title: "Missing",
      }),
    ).rejects.toThrow(/Task not found/);
  });

  it("resolves both absolute and relative API URLs into valid WebSocket URLs", () => {
    expect(resolveWebSocketUrl("/trpc", "https://demo.example.com")).toBe(
      "wss://demo.example.com/trpc",
    );
    expect(resolveWebSocketUrl("/trpc", "http://localhost:8080")).toBe("ws://localhost:8080/trpc");
    expect(resolveWebSocketUrl("http://localhost:3000/trpc", "http://localhost:5173")).toBe(
      "ws://localhost:3000/trpc",
    );
  });

  it("supports preloading the demo agent engine and runtime lazy demo link delegation", async () => {
    preloadDemoAgentEngine();
    const lazyClient = createTRPCClient<AppRouter>({
      links: [createLazyDemoLink()],
    });
    const tasks = await lazyClient.task.list.query({ limit: 5 });
    expect(tasks.data.length).toBeGreaterThan(0);
    expect(tasks.total).toBeGreaterThanOrEqual(8);
  });
});
