import { TRPCError } from "@trpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AgentTrace,
  AiServiceError,
  Conversation,
  ConversationNotFoundError,
  type ConversationService,
  Goal,
  GoalNotFoundError,
  type GoalService,
  Message,
  MilestoneNotFoundError,
  Note,
  NoteNotFoundError,
  type NoteService,
  Task,
  TaskNotFoundError,
  type TaskService,
  ValidationError,
} from "../../domain/index.js";
import { createLogger } from "../logging/index.js";
import { RateLimiter } from "../middleware/index.js";
import { createAgentRouter } from "./agent.router.js";
import { createAppRouter } from "./app.js";
import { createGoalRouter } from "./goal.router.js";
import { createNoteRouter } from "./note.router.js";
import { createTaskRouter } from "./task.router.js";
import { createCallerFactory, type TRPCContext } from "./trpc.js";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";
const now = new Date("2026-01-15T12:00:00Z");

function makeTask() {
  return Task.reconstitute({
    id: VALID_UUID,
    title: "Test task",
    description: null,
    status: "pending",
    priority: "high",
    dueDate: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
  });
}

function makeGoal() {
  return Goal.reconstitute({
    id: VALID_UUID,
    title: "Test goal",
    description: null,
    status: "active",
    category: "fitness",
    targetDate: null,
    milestones: [],
    createdAt: now,
    updatedAt: now,
  });
}

function makeConversation() {
  return Conversation.reconstitute({
    id: VALID_UUID,
    title: "Chat",
    summary: null,
    createdAt: now,
    updatedAt: now,
  });
}

function makeNote() {
  return Note.reconstitute({
    id: VALID_UUID,
    title: "Test note",
    content: "Body",
    category: "general",
    tags: ["work"],
    createdAt: now,
    updatedAt: now,
  });
}

function makeMessage() {
  return Message.reconstitute({
    id: VALID_UUID_2,
    conversationId: VALID_UUID,
    role: "user",
    content: "Edited message",
    createdAt: now,
  });
}

function createMocks() {
  const taskService = {
    list: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
  } as unknown as TaskService;

  const noteService = {
    list: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getAllTags: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
  } as unknown as NoteService;

  const goalService = {
    list: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    toggleMilestone: vi.fn(),
    bulkDelete: vi.fn(),
  } as unknown as GoalService;

  const conversationService = {
    create: vi.fn(),
    findById: vi.fn(),
    list: vi.fn(),
    searchConversations: vi.fn(),
    updateConversationTitle: vi.fn(),
    delete: vi.fn(),
    getMessages: vi.fn(),
    editMessage: vi.fn(),
    deleteMessage: vi.fn(),
    chat: vi.fn(),
    chatStream: vi.fn(),
  } as unknown as ConversationService;

  const appRouter = createAppRouter(
    createTaskRouter(taskService),
    createNoteRouter(noteService),
    createGoalRouter(goalService),
    createAgentRouter(conversationService),
  );

  const createCaller = createCallerFactory(appRouter);

  return { taskService, noteService, goalService, conversationService, createCaller };
}

describe("tRPC routers validation & error mapping", () => {
  let activeLimiter: RateLimiter | undefined;

  afterEach(() => {
    activeLimiter?.destroy();
    activeLimiter = undefined;
  });

  describe("input validation", () => {
    it("rejects invalid UUIDs with BAD_REQUEST", async () => {
      const { createCaller } = createMocks();
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.task.getById({ id: "not-a-uuid" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(caller.note.delete({ id: "bad-id" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.goal.toggleMilestone({ goalId: "bad", milestoneId: VALID_UUID }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("rejects invalid ISO dates on dueDate and targetDate with BAD_REQUEST", async () => {
      const { createCaller, taskService, goalService } = createMocks();
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(
        caller.task.create({ title: "Task", dueDate: "not-a-date" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      await expect(
        caller.task.update({ id: VALID_UUID, dueDate: "2026-02-30" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      await expect(
        caller.goal.create({ title: "Goal", targetDate: "2026-13-01" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

      expect(taskService.create).not.toHaveBeenCalled();
      expect(goalService.create).not.toHaveBeenCalled();
    });

    it("accepts valid ISO date and timestamp strings", async () => {
      const { createCaller, taskService, goalService } = createMocks();
      vi.mocked(taskService.create).mockResolvedValue(makeTask());
      vi.mocked(goalService.create).mockResolvedValue(makeGoal());
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await caller.task.create({ title: "Task", dueDate: "2026-06-01" });
      await caller.goal.create({ title: "Goal", targetDate: "2026-06-01T12:00:00Z" });

      expect(taskService.create).toHaveBeenCalledWith(
        expect.objectContaining({ dueDate: "2026-06-01" }),
      );
      expect(goalService.create).toHaveBeenCalledWith(
        expect.objectContaining({ targetDate: "2026-06-01T12:00:00Z" }),
      );
    });

    it("rejects whitespace-only strings across routers", async () => {
      const { createCaller } = createMocks();
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.task.create({ title: "   " })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(caller.note.search({ query: "   " })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.agent.chat({ conversationId: VALID_UUID, message: "   \n  " }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("passes priority and tag filters through task.list", async () => {
      const { createCaller, taskService } = createMocks();
      vi.mocked(taskService.list).mockResolvedValue({
        data: [makeTask()],
        total: 1,
        limit: 10,
        offset: 5,
      });
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const result = await caller.task.list({
        status: "pending",
        priority: "high",
        tag: "work",
        limit: 10,
        offset: 5,
        sortBy: "priority",
        sortOrder: "desc",
      });

      expect(taskService.list).toHaveBeenCalledWith(
        { status: "pending", priority: "high", tag: "work" },
        { limit: 10, offset: 5, sortBy: "priority", sortOrder: "desc" },
      );
      expect(result.data).toHaveLength(1);

      await expect(caller.task.list({ tag: "   " })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("accepts nullable description on task.create and task.update", async () => {
      const { createCaller, taskService } = createMocks();
      vi.mocked(taskService.create).mockResolvedValue(makeTask());
      vi.mocked(taskService.update).mockResolvedValue(makeTask());
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await caller.task.create({ title: "No desc", description: null });
      await caller.task.update({ id: VALID_UUID, description: null });

      expect(taskService.create).toHaveBeenCalledWith(
        expect.objectContaining({ description: null }),
      );
      expect(taskService.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: VALID_UUID, description: null }),
      );
    });

    it("rejects NUL bytes across router string inputs", async () => {
      const { createCaller } = createMocks();
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.task.create({ title: "Buy\u0000milk" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.task.create({ title: "Ok", description: "bad\u0000desc" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        caller.task.create({ title: "Ok", tags: ["bad\u0000tag"] }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        caller.note.create({ title: "Ok", content: "body\u0000nul" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(caller.note.search({ query: "q\u0000uery" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.agent.createConversation({ title: "chat\u0000title" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        caller.agent.chat({ conversationId: VALID_UUID, message: "hi\u0000there" }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("enforces offset, sortOrder, and max-length bounds", async () => {
      const { createCaller } = createMocks();
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.task.list({ offset: 100_001 })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(caller.note.list({ offset: 100_001 })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(caller.goal.list({ offset: 100_001 })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.goal.create({
          title: "Goal",
          milestones: [{ title: "Step", sortOrder: 10_001 }],
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(caller.task.create({ title: "a".repeat(501) })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await expect(
        caller.task.create({ title: "Ok", description: "d".repeat(10_001) }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        caller.note.create({ title: "Ok", content: "c".repeat(100_001) }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        caller.task.create({ title: "Ok", tags: Array(51).fill("tag") }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });

  describe("domain AppError to tRPC code mapping", () => {
    it("maps NotFound domain errors to NOT_FOUND instead of INTERNAL_SERVER_ERROR", async () => {
      const { createCaller, taskService, noteService, goalService, conversationService } =
        createMocks();
      vi.mocked(taskService.delete).mockRejectedValue(new TaskNotFoundError(VALID_UUID));
      vi.mocked(noteService.delete).mockRejectedValue(new NoteNotFoundError(VALID_UUID));
      vi.mocked(goalService.delete).mockRejectedValue(new GoalNotFoundError(VALID_UUID));
      vi.mocked(goalService.toggleMilestone).mockRejectedValue(
        new MilestoneNotFoundError(VALID_UUID_2, VALID_UUID),
      );
      vi.mocked(conversationService.chat).mockRejectedValue(
        new ConversationNotFoundError(VALID_UUID),
      );

      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.task.delete({ id: VALID_UUID })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(caller.note.delete({ id: VALID_UUID })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(caller.goal.delete({ id: VALID_UUID })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller.goal.toggleMilestone({ goalId: VALID_UUID, milestoneId: VALID_UUID_2 }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        caller.agent.chat({ conversationId: VALID_UUID, message: "Hi" }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });

    it("maps domain ValidationError to BAD_REQUEST", async () => {
      const { createCaller, noteService } = createMocks();
      vi.mocked(noteService.create).mockRejectedValue(new ValidationError("Bad payload"));
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      await expect(caller.note.create({ title: "Ok", content: "Body" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("redacts secrets from AiServiceError messages in production", async () => {
      const { createCaller, conversationService } = createMocks();
      const fakeGeminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
      vi.mocked(conversationService.chat).mockRejectedValue(
        new AiServiceError(`Upstream rejected ${fakeGeminiKey}`),
      );
      const caller = createCaller({
        logger: createLogger({ enabled: false }),
        includeErrorStack: false,
      });

      let caught: unknown;
      try {
        await caller.agent.chat({ conversationId: VALID_UUID, message: "Hi" });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TRPCError);
      expect((caught as TRPCError).code).toBe("SERVICE_UNAVAILABLE");
      expect((caught as TRPCError).message).toBe("Upstream rejected [redacted]");
      expect((caught as TRPCError).message).not.toContain(fakeGeminiKey);
    });
  });

  describe("agent.chatStream error propagation", () => {
    it("streams chunks cleanly on success", async () => {
      const { createCaller, conversationService } = createMocks();
      vi.mocked(conversationService.chatStream).mockImplementation(async function* () {
        yield { text: "Hello ", done: false, conversationId: VALID_UUID };
        yield { text: "", done: true, conversationId: VALID_UUID };
      });
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const stream = await caller.agent.chatStream({
        conversationId: VALID_UUID,
        message: "Hi",
      });

      const chunks: Array<{ text: string; done: boolean }> = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(chunks).toEqual([
        { text: "Hello ", done: false, conversationId: VALID_UUID },
        { text: "", done: true, conversationId: VALID_UUID },
      ]);
    });

    it("propagates live and final trace payloads through agent.chatStream", async () => {
      const { createCaller, conversationService } = createMocks();
      const liveTrace: AgentTrace = {
        version: 1,
        routedAgent: "TaskAgent",
        rationale: "Delegated to TaskAgent via RouterAgent",
        crossDomain: false,
        totalDurationMs: 3,
        tools: [
          {
            id: "fc-1",
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            crossDomain: false,
            argsSummary: "{}",
            status: "running",
            durationMs: 0,
          },
        ],
      };
      const doneTrace: AgentTrace = {
        ...liveTrace,
        totalDurationMs: 12,
        tools: [{ ...liveTrace.tools[0], status: "ok", resultSummary: "0 items", durationMs: 9 }],
      };

      vi.mocked(conversationService.chatStream).mockImplementation(async function* () {
        yield { text: "", done: false, conversationId: VALID_UUID, trace: liveTrace };
        yield { text: "No tasks yet.", done: false, conversationId: VALID_UUID };
        yield { text: "", done: true, conversationId: VALID_UUID, trace: doneTrace };
      });

      const caller = createCaller({ logger: createLogger({ enabled: false }) });
      const stream = await caller.agent.chatStream({
        conversationId: VALID_UUID,
        message: "Show tasks",
      });

      const chunks: Array<{
        text: string;
        done: boolean;
        conversationId: string;
        trace?: AgentTrace;
      }> = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      expect(chunks).toEqual([
        { text: "", done: false, conversationId: VALID_UUID, trace: liveTrace },
        { text: "No tasks yet.", done: false, conversationId: VALID_UUID },
        { text: "", done: true, conversationId: VALID_UUID, trace: doneTrace },
      ]);
    });

    it("propagates domain errors as TRPCError instead of swallowing them", async () => {
      const { createCaller, conversationService } = createMocks();
      const failingGenerator: AsyncGenerator<
        { text: string; done: boolean; conversationId: string },
        void,
        unknown
      > = {
        next: () => Promise.reject(new ConversationNotFoundError(VALID_UUID)),
        return: () => Promise.resolve({ value: undefined, done: true }),
        throw: (err) => Promise.reject(err),
        [Symbol.asyncIterator]() {
          return this;
        },
      };
      vi.mocked(conversationService.chatStream).mockReturnValue(failingGenerator);
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const stream = await caller.agent.chatStream({
        conversationId: VALID_UUID,
        message: "Hi",
      });

      let caught: unknown;
      try {
        for await (const _chunk of stream) {
          // should throw before yielding
        }
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TRPCError);
      expect((caught as TRPCError).code).toBe("NOT_FOUND");
    });

    it("maps AI outages in chatStream to SERVICE_UNAVAILABLE", async () => {
      const { createCaller, conversationService } = createMocks();
      vi.mocked(conversationService.chatStream).mockImplementation(async function* () {
        yield { text: "Partial", done: false, conversationId: VALID_UUID };
        throw new AiServiceError("Upstream unavailable");
      });
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const stream = await caller.agent.chatStream({
        conversationId: VALID_UUID,
        message: "Hi",
      });

      const received: string[] = [];
      let caught: unknown;
      try {
        for await (const chunk of stream) {
          received.push(chunk.text);
        }
      } catch (err) {
        caught = err;
      }

      expect(received).toEqual(["Partial"]);
      expect(caught).toBeInstanceOf(TRPCError);
      expect((caught as TRPCError).code).toBe("SERVICE_UNAVAILABLE");
    });

    it("forwards subscription AbortSignal to conversationService.chatStream and exits cleanly on abort", async () => {
      const { createCaller, conversationService } = createMocks();
      const ac = new AbortController();
      let capturedSignal: AbortSignal | undefined;

      vi.mocked(conversationService.chatStream).mockImplementation(async function* (input) {
        capturedSignal = input.signal;
        yield { text: "Start", done: false, conversationId: VALID_UUID };
        await new Promise<never>((_resolve, reject) => {
          const rejectAbort = () => {
            const err = new Error("Client disconnected");
            err.name = "AbortError";
            reject(err);
          };
          if (input.signal?.aborted) {
            rejectAbort();
            return;
          }
          input.signal?.addEventListener("abort", rejectAbort, { once: true });
        });
      });

      const caller = createCaller(
        { logger: createLogger({ enabled: false }) },
        { signal: ac.signal },
      );
      const stream = await caller.agent.chatStream({
        conversationId: VALID_UUID,
        message: "Hi",
      });

      const received: string[] = [];
      for await (const chunk of stream) {
        received.push(chunk.text);
        ac.abort();
      }

      expect(capturedSignal).toBe(ac.signal);
      expect(received).toEqual(["Start"]);
    });
  });

  describe("tRPC AI rate-limiting middleware", () => {
    it("enforces rate limits on agent.chat and agent.chatStream via procedure middleware", async () => {
      const { createCaller, conversationService } = createMocks();
      vi.mocked(conversationService.chat).mockResolvedValue({
        response: "Hi!",
        conversationId: VALID_UUID,
      });
      vi.mocked(conversationService.create).mockResolvedValue(makeConversation());
      vi.mocked(conversationService.chatStream).mockImplementation(async function* () {
        yield { text: "", done: true, conversationId: VALID_UUID };
      });

      activeLimiter = new RateLimiter({ windowMs: 60_000, maxRequests: 1, enabled: true });
      const ctx: TRPCContext = {
        clientKey: "client-1",
        logger: createLogger({ enabled: false }),
        aiRateLimiter: activeLimiter,
      };
      const caller = createCaller(ctx);

      // First AI call passes
      await caller.agent.chat({ conversationId: VALID_UUID, message: "Hello" });

      // Second AI call (batched HTTP or WS chatStream) is rejected with TOO_MANY_REQUESTS
      await expect(
        caller.agent.chat({ conversationId: VALID_UUID, message: "Again" }),
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

      await expect(
        caller.agent.chatStream({ conversationId: VALID_UUID, message: "Stream" }),
      ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

      // Non-AI endpoints remain unaffected
      const conv = await caller.agent.createConversation({ title: "Allowed" });
      expect(conv.id).toBe(VALID_UUID);
    });
  });

  describe("additional router procedures", () => {
    it("handles task bulkUpdate and bulkDelete", async () => {
      const { createCaller, taskService } = createMocks();
      vi.mocked(taskService.bulkUpdate).mockResolvedValue(2);
      vi.mocked(taskService.bulkDelete).mockResolvedValue(2);
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const updated = await caller.task.bulkUpdate({
        ids: [VALID_UUID, VALID_UUID_2],
        status: "completed",
        tags: ["done"],
      });
      expect(updated).toEqual({ count: 2 });
      expect(taskService.bulkUpdate).toHaveBeenCalledWith(
        [VALID_UUID, VALID_UUID_2],
        expect.objectContaining({ status: "completed", tags: ["done"] }),
      );

      const deleted = await caller.task.bulkDelete({ ids: [VALID_UUID, VALID_UUID_2] });
      expect(deleted).toEqual({ count: 2 });
    });

    it("handles note getAllTags, getById, bulkUpdate, and bulkDelete", async () => {
      const { createCaller, noteService } = createMocks();
      vi.mocked(noteService.list).mockResolvedValue({
        data: [makeNote()],
        total: 1,
        limit: 20,
        offset: 0,
      });
      vi.mocked(noteService.getAllTags).mockResolvedValue(["api", "work"]);
      vi.mocked(noteService.findById).mockResolvedValue(makeNote());
      vi.mocked(noteService.bulkUpdate).mockResolvedValue(1);
      vi.mocked(noteService.bulkDelete).mockResolvedValue(1);
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const listed = await caller.note.list({
        category: "general",
        limit: 20,
        offset: 0,
        sortBy: "title",
        sortOrder: "asc",
      });
      expect(listed).toEqual({
        data: [makeNote().toJSON()],
        total: 1,
        limit: 20,
        offset: 0,
      });
      expect(noteService.list).toHaveBeenCalledWith(
        { category: "general", tag: undefined },
        { limit: 20, offset: 0, sortBy: "title", sortOrder: "asc" },
      );

      expect(await caller.note.getAllTags()).toEqual(["api", "work"]);
      expect((await caller.note.getById({ id: VALID_UUID }))?.title).toBe("Test note");
      expect(await caller.note.bulkUpdate({ ids: [VALID_UUID], category: "idea" })).toEqual({
        count: 1,
      });
      expect(await caller.note.bulkDelete({ ids: [VALID_UUID] })).toEqual({ count: 1 });
      await expect(caller.note.bulkDelete({ ids: [] })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    it("handles goal list, getById, search, and bulkDelete", async () => {
      const { createCaller, goalService } = createMocks();
      vi.mocked(goalService.list).mockResolvedValue({
        data: [makeGoal()],
        total: 1,
        limit: 15,
        offset: 5,
      });
      vi.mocked(goalService.findById).mockResolvedValue(makeGoal());
      vi.mocked(goalService.search).mockResolvedValue([makeGoal()]);
      vi.mocked(goalService.bulkDelete).mockResolvedValue(1);
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      const listed = await caller.goal.list({
        status: "active",
        limit: 15,
        offset: 5,
        sortBy: "targetDate",
        sortOrder: "desc",
      });
      expect(listed).toEqual({
        data: [makeGoal().toJSON()],
        total: 1,
        limit: 15,
        offset: 5,
      });
      expect(goalService.list).toHaveBeenCalledWith(
        { status: "active", category: undefined },
        { limit: 15, offset: 5, sortBy: "targetDate", sortOrder: "desc" },
      );

      expect((await caller.goal.getById({ id: VALID_UUID }))?.title).toBe("Test goal");
      expect(await caller.goal.search({ query: "fit", status: "active" })).toHaveLength(1);
      expect(await caller.goal.bulkDelete({ ids: [VALID_UUID] })).toEqual({ count: 1 });
    });

    it("handles agent conversation and message management procedures", async () => {
      const { createCaller, conversationService } = createMocks();
      vi.mocked(conversationService.searchConversations).mockResolvedValue([makeConversation()]);
      vi.mocked(conversationService.updateConversationTitle).mockResolvedValue(makeConversation());
      vi.mocked(conversationService.editMessage).mockResolvedValue(makeMessage());
      vi.mocked(conversationService.deleteMessage).mockResolvedValue(true);
      vi.mocked(conversationService.delete).mockResolvedValue(true);
      const caller = createCaller({ logger: createLogger({ enabled: false }) });

      expect(await caller.agent.searchConversations({ query: "Chat" })).toHaveLength(1);
      expect(
        (await caller.agent.updateConversationTitle({ id: VALID_UUID, title: "Renamed" })).id,
      ).toBe(VALID_UUID);
      expect(
        (await caller.agent.editMessage({ id: VALID_UUID_2, content: "Edited message" })).content,
      ).toBe("Edited message");
      expect(await caller.agent.deleteMessage({ id: VALID_UUID_2 })).toEqual({ success: true });
      expect(await caller.agent.deleteConversation({ id: VALID_UUID })).toEqual({ success: true });
    });
  });
});
