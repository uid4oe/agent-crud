import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTrace, AiAgentPort } from "../shared/index.js";
import {
  ConversationNotFoundError,
  MessageNotEditableError,
  MessageNotFoundError,
} from "../shared/index.js";
import { ConversationService } from "./conversation.service.js";
import { Conversation } from "./entities/conversation.entity.js";
import { Message } from "./entities/message.entity.js";
import type { ConversationRepositoryPort } from "./ports/conversation.repository.port.js";
import type { MessageRepositoryPort } from "./ports/message.repository.port.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const now = new Date("2026-01-15T12:00:00Z");

function makeConversation(
  overrides: Partial<{ id: string; title: string | null; summary: string | null }> = {},
): Conversation {
  return Conversation.reconstitute({
    id: overrides.id ?? "c-1",
    title: overrides.title !== undefined ? overrides.title : "Test Conversation",
    summary: overrides.summary ?? null,
    createdAt: now,
    updatedAt: now,
  });
}

function makeMessage(
  overrides: Partial<{
    id: string;
    conversationId: string;
    role: "user" | "model";
    content: string;
  }> = {},
): Message {
  return Message.reconstitute({
    id: overrides.id ?? "msg-1",
    conversationId: overrides.conversationId ?? "c-1",
    role: overrides.role ?? "user",
    content: overrides.content ?? "Hello",
    createdAt: now,
  });
}

function mockConversationRepo(): ConversationRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    updateTitle: vi.fn(),
    updateSummary: vi.fn(),
    touch: vi.fn(),
    delete: vi.fn(),
  };
}

function mockMessageRepo(): MessageRepositoryPort {
  return {
    findByConversationId: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
    updateContent: vi.fn(),
    deleteMessage: vi.fn(),
  };
}

function mockAiAgent(): AiAgentPort {
  return {
    chat: vi.fn(),
    chatStream: vi.fn(),
    generateTitle: vi.fn(),
    summarizeConversation: vi.fn(),
    evictSession: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ConversationService", () => {
  let conversationRepo: ReturnType<typeof mockConversationRepo>;
  let messageRepo: ReturnType<typeof mockMessageRepo>;
  let aiAgent: ReturnType<typeof mockAiAgent>;
  let service: ConversationService;

  beforeEach(() => {
    conversationRepo = mockConversationRepo();
    messageRepo = mockMessageRepo();
    aiAgent = mockAiAgent();
    service = new ConversationService(conversationRepo, messageRepo, aiAgent);
  });

  // -----------------------------------------------------------------------
  // list
  // -----------------------------------------------------------------------

  describe("list", () => {
    it("returns all conversations from repository", async () => {
      const conversations = [makeConversation()];
      vi.mocked(conversationRepo.findAll).mockResolvedValue(conversations);

      const result = await service.list();
      expect(result).toEqual(conversations);
    });
  });

  // -----------------------------------------------------------------------
  // findById
  // -----------------------------------------------------------------------

  describe("findById", () => {
    it("returns conversation when found", async () => {
      const conv = makeConversation();
      vi.mocked(conversationRepo.findById).mockResolvedValue(conv);

      const result = await service.findById("c-1");
      expect(result?.id).toBe("c-1");
    });

    it("returns null when not found", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(null);

      const result = await service.findById("missing");
      expect(result).toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // create
  // -----------------------------------------------------------------------

  describe("create", () => {
    it("creates conversation with default title", async () => {
      vi.mocked(conversationRepo.create).mockResolvedValue(makeConversation());

      await service.create();
      expect(conversationRepo.create).toHaveBeenCalledWith({ title: "New Conversation" });
    });

    it("creates conversation with custom title", async () => {
      vi.mocked(conversationRepo.create).mockResolvedValue(makeConversation({ title: "Custom" }));

      await service.create({ title: "Custom" });
      expect(conversationRepo.create).toHaveBeenCalledWith({ title: "Custom" });
    });
  });

  // -----------------------------------------------------------------------
  // delete
  // -----------------------------------------------------------------------

  describe("delete", () => {
    it("deletes existing conversation directly and evicts cached AI session", async () => {
      vi.mocked(conversationRepo.delete).mockResolvedValue(true);

      const result = await service.delete({ id: "c-1" });
      expect(result).toBe(true);
      expect(conversationRepo.findById).not.toHaveBeenCalled();
      expect(conversationRepo.delete).toHaveBeenCalledWith("c-1");
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("throws ConversationNotFoundError when not found", async () => {
      vi.mocked(conversationRepo.delete).mockResolvedValue(false);

      await expect(service.delete({ id: "missing" })).rejects.toThrow(ConversationNotFoundError);
      expect(conversationRepo.findById).not.toHaveBeenCalled();
      expect(conversationRepo.delete).toHaveBeenCalledWith("missing");
      expect(aiAgent.evictSession).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // getMessages
  // -----------------------------------------------------------------------

  describe("getMessages", () => {
    it("returns messages for a conversation", async () => {
      const messages = [makeMessage()];
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue(messages);

      const result = await service.getMessages({ conversationId: "c-1" });
      expect(result).toEqual(messages);
    });
  });

  // -----------------------------------------------------------------------
  // updateConversationTitle
  // -----------------------------------------------------------------------

  describe("updateConversationTitle", () => {
    it("updates and returns conversation", async () => {
      vi.mocked(conversationRepo.updateTitle).mockResolvedValue(
        makeConversation({ title: "New Title" }),
      );

      const result = await service.updateConversationTitle("c-1", "New Title");
      expect(result.title).toBe("New Title");
    });

    it("throws when conversation not found", async () => {
      vi.mocked(conversationRepo.updateTitle).mockResolvedValue(null);

      await expect(service.updateConversationTitle("missing", "Title")).rejects.toThrow(
        ConversationNotFoundError,
      );
    });
  });

  // -----------------------------------------------------------------------
  // editMessage
  // -----------------------------------------------------------------------

  describe("editMessage", () => {
    it("edits a user message and evicts cached AI session", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(
        makeMessage({ conversationId: "c-1", role: "user" }),
      );
      vi.mocked(messageRepo.updateContent).mockResolvedValue(makeMessage({ content: "Updated" }));

      const result = await service.editMessage("msg-1", "Updated");
      expect(result.content).toBe("Updated");
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("throws MessageNotFoundError when message not found", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(null);

      await expect(service.editMessage("missing", "text")).rejects.toThrow(MessageNotFoundError);
    });

    it("throws MessageNotEditableError when trying to edit a model message", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(makeMessage({ role: "model" }));

      await expect(service.editMessage("msg-1", "text")).rejects.toThrow(MessageNotEditableError);
    });

    it("throws MessageNotFoundError when update fails", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(makeMessage({ role: "user" }));
      vi.mocked(messageRepo.updateContent).mockResolvedValue(null);

      await expect(service.editMessage("msg-1", "text")).rejects.toThrow(MessageNotFoundError);
    });
  });

  // -----------------------------------------------------------------------
  // deleteMessage
  // -----------------------------------------------------------------------

  describe("deleteMessage", () => {
    it("deletes existing message and evicts cached AI session", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(makeMessage({ conversationId: "c-1" }));
      vi.mocked(messageRepo.deleteMessage).mockResolvedValue(true);

      const result = await service.deleteMessage("msg-1");
      expect(result).toBe(true);
      expect(messageRepo.deleteMessage).toHaveBeenCalledWith("msg-1");
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("throws MessageNotFoundError when message does not exist", async () => {
      vi.mocked(messageRepo.findById).mockResolvedValue(null);

      await expect(service.deleteMessage("missing")).rejects.toThrow(MessageNotFoundError);
      expect(messageRepo.deleteMessage).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // searchConversations
  // -----------------------------------------------------------------------

  describe("searchConversations", () => {
    it("delegates to conversation repository", async () => {
      vi.mocked(conversationRepo.search).mockResolvedValue([makeConversation()]);

      const result = await service.searchConversations("test");
      expect(result).toHaveLength(1);
      expect(conversationRepo.search).toHaveBeenCalledWith("test");
    });
  });

  // -----------------------------------------------------------------------
  // chat
  // -----------------------------------------------------------------------

  describe("chat", () => {
    it("throws ConversationNotFoundError without creating messages when conversation is missing", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(null);

      await expect(service.chat({ conversationId: "missing", message: "Hello" })).rejects.toThrow(
        ConversationNotFoundError,
      );

      expect(messageRepo.create).not.toHaveBeenCalled();
      expect(aiAgent.chat).not.toHaveBeenCalled();
    });

    it("saves user message, calls AI, saves response", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ id: "msg-1", role: "user", content: "Hello" }),
      ]);
      vi.mocked(aiAgent.chat).mockResolvedValue("Hi there!");

      const result = await service.chat({
        conversationId: "c-1",
        message: "Hello",
      });

      expect(result.response).toBe("Hi there!");
      expect(result.conversationId).toBe("c-1");
      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "user", content: "Hello" }),
      );
      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "model", content: "Hi there!" }),
      );
      expect(conversationRepo.touch).toHaveBeenCalledWith("c-1");
    });

    it("generates title on first message when title is default 'New Conversation'", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(
        makeConversation({ title: "New Conversation" }),
      );
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user", content: "Hello" }),
      ]);
      vi.mocked(aiAgent.chat).mockResolvedValue("Hi!");
      vi.mocked(aiAgent.generateTitle).mockResolvedValue("Greeting Chat");
      vi.mocked(conversationRepo.updateTitle).mockResolvedValue(makeConversation());

      await service.chat({ conversationId: "c-1", message: "Hello" });

      await new Promise((r) => setTimeout(r, 10));

      expect(aiAgent.generateTitle).toHaveBeenCalledWith("Hello", "Hi!");
      expect(conversationRepo.updateTitle).toHaveBeenCalledWith("c-1", "Greeting Chat");
    });

    it("generates title on first message when title is null", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation({ title: null }));
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user", content: "Plan sprint" }),
      ]);
      vi.mocked(aiAgent.chat).mockResolvedValue("Ready!");
      vi.mocked(aiAgent.generateTitle).mockResolvedValue("Sprint Planning");
      vi.mocked(conversationRepo.updateTitle).mockResolvedValue(makeConversation());

      await service.chat({ conversationId: "c-1", message: "Plan sprint" });
      await new Promise((r) => setTimeout(r, 10));

      expect(aiAgent.generateTitle).toHaveBeenCalledWith("Plan sprint", "Ready!");
    });

    it("preserves custom conversation title on turn 1 without calling generateTitle", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(
        makeConversation({ title: "Q2 Roadmap Planning" }),
      );
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user", content: "Hello" }),
      ]);
      vi.mocked(aiAgent.chat).mockResolvedValue("Hi!");

      await service.chat({ conversationId: "c-1", message: "Hello" });
      await new Promise((r) => setTimeout(r, 10));

      expect(aiAgent.generateTitle).not.toHaveBeenCalled();
      expect(conversationRepo.updateTitle).not.toHaveBeenCalled();
    });

    it("strips protocol tags from history messages passed to AI and from summarized messages", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(conversationRepo.touch).mockResolvedValue();

      const nineMessages: Message[] = [];
      for (let i = 0; i < 4; i++) {
        nineMessages.push(makeMessage({ id: `u-${i}`, role: "user", content: `Q${i}` }));
        nineMessages.push(
          makeMessage({
            id: `m-${i}`,
            role: "model",
            content: `<routing-info>TaskAgent</routing-info>\nAnswer ${i}\n<task-card>{"id":"t-${i}","title":"Task ${i}"}</task-card>\n<agent-trace>{"version":1}</agent-trace>`,
          }),
        );
      }
      nineMessages.push(makeMessage({ id: "u-4", role: "user", content: "Q4" }));

      vi.mocked(messageRepo.findByConversationId).mockResolvedValue(nineMessages);
      vi.mocked(messageRepo.create)
        .mockResolvedValueOnce(nineMessages[8])
        .mockResolvedValueOnce(
          makeMessage({
            id: "m-4",
            role: "model",
            content:
              '<routing-info>TaskAgent</routing-info>\nAnswer 4\n<agent-trace>{"version":1}</agent-trace>',
          }),
        );
      vi.mocked(aiAgent.chat).mockResolvedValue(
        '<routing-info>TaskAgent</routing-info>\nAnswer 4\n<agent-trace>{"version":1}</agent-trace>',
      );
      vi.mocked(aiAgent.summarizeConversation).mockResolvedValue("Clean summary");
      vi.mocked(conversationRepo.updateSummary).mockResolvedValue(makeConversation());

      await service.chat({ conversationId: "c-1", message: "Q4" });
      await new Promise((r) => setTimeout(r, 10));

      const passedHistory = vi.mocked(aiAgent.chat).mock.calls[0][2]!;
      expect(passedHistory[1]).toEqual({ role: "model", content: "Answer 0" });
      for (const entry of passedHistory) {
        expect(entry.content).not.toContain("<routing-info>");
        expect(entry.content).not.toContain("<task-card>");
        expect(entry.content).not.toContain("<agent-trace>");
      }

      const summaryInput = vi.mocked(aiAgent.summarizeConversation).mock.calls[0][0];
      expect(summaryInput).toContain("model: Answer 4");
      expect(summaryInput).not.toContain("<routing-info>");
      expect(summaryInput).not.toContain("<task-card>");
      expect(summaryInput).not.toContain("<agent-trace>");
    });

    it("triggers summarization on 5th alternating exchange (10 messages after model reply)", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(conversationRepo.touch).mockResolvedValue();

      // 4 prior user/model pairs (8 messages) + current user message = 9 before model reply
      const nineMessages: Message[] = [];
      for (let i = 0; i < 4; i++) {
        nineMessages.push(makeMessage({ id: `u-${i}`, role: "user", content: `Q${i}` }));
        nineMessages.push(makeMessage({ id: `m-${i}`, role: "model", content: `A${i}` }));
      }
      nineMessages.push(makeMessage({ id: "u-4", role: "user", content: "Q4" }));

      vi.mocked(messageRepo.findByConversationId).mockResolvedValue(nineMessages);
      vi.mocked(messageRepo.create)
        .mockResolvedValueOnce(nineMessages[8])
        .mockResolvedValueOnce(makeMessage({ id: "m-4", role: "model", content: "A4" }));
      vi.mocked(aiAgent.chat).mockResolvedValue("A4");
      vi.mocked(aiAgent.summarizeConversation).mockResolvedValue("Summary of 5 exchanges");
      vi.mocked(conversationRepo.updateSummary).mockResolvedValue(makeConversation());

      await service.chat({ conversationId: "c-1", message: "Q4" });
      await new Promise((r) => setTimeout(r, 10));

      expect(aiAgent.summarizeConversation).toHaveBeenCalledTimes(1);
      expect(aiAgent.summarizeConversation).toHaveBeenCalledWith(
        expect.stringContaining("model: A4"),
      );
      expect(conversationRepo.updateSummary).toHaveBeenCalledWith("c-1", "Summary of 5 exchanges");
    });

    it("builds history with system summary without consecutive user turns", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(
        makeConversation({ summary: "Previously discussed tasks." }),
      );
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ id: "u-1", role: "user", content: "First question" }),
        makeMessage({ id: "m-1", role: "model", content: "First answer" }),
        makeMessage({ id: "u-2", role: "user", content: "Current question" }),
      ]);
      vi.mocked(aiAgent.chat).mockResolvedValue("Second answer");

      await service.chat({ conversationId: "c-1", message: "Current question" });

      const passedHistory = vi.mocked(aiAgent.chat).mock.calls[0][2];
      expect(passedHistory).toEqual([
        { role: "system", content: "Previous conversation summary: Previously discussed tasks." },
        { role: "user", content: "First question" },
        { role: "model", content: "First answer" },
      ]);
    });

    it("does not persist synthetic error message, evicts session, and re-throws on AI failure", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);
      vi.mocked(aiAgent.chat).mockRejectedValue(new Error("AI down"));

      await expect(service.chat({ conversationId: "c-1", message: "Hello" })).rejects.toThrow(
        "AI down",
      );

      expect(messageRepo.create).toHaveBeenCalledTimes(1);
      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "user", content: "Hello" }),
      );
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("serializes concurrent turns on the same conversationId", async () => {
      const timeline: string[] = [];
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.create).mockImplementation(async (input) => {
        timeline.push(`save:${input.role}:${input.content}`);
        return makeMessage({ role: input.role, content: input.content });
      });
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);
      vi.mocked(aiAgent.chat).mockImplementation(async (_id, msg) => {
        timeline.push(`ai-start:${msg}`);
        await new Promise((r) => setTimeout(r, 25));
        timeline.push(`ai-end:${msg}`);
        return `reply:${msg}`;
      });

      await Promise.all([
        service.chat({ conversationId: "c-1", message: "first" }),
        service.chat({ conversationId: "c-1", message: "second" }),
      ]);

      expect(timeline).toEqual([
        "save:user:first",
        "ai-start:first",
        "ai-end:first",
        "save:model:reply:first",
        "save:user:second",
        "ai-start:second",
        "ai-end:second",
        "save:model:reply:second",
      ]);
    });
  });

  // -----------------------------------------------------------------------
  // chatStream
  // -----------------------------------------------------------------------

  describe("chatStream", () => {
    it("throws ConversationNotFoundError without creating messages when conversation is missing", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(null);

      await expect(async () => {
        for await (const _chunk of service.chatStream({
          conversationId: "missing",
          message: "Hi",
        })) {
          // consume
        }
      }).rejects.toThrow(ConversationNotFoundError);

      expect(messageRepo.create).not.toHaveBeenCalled();
      expect(aiAgent.chatStream).not.toHaveBeenCalled();
    });

    it("streams chunks from AI agent", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user" }),
      ]);

      async function* fakeStream() {
        yield { text: "Hello ", done: false };
        yield { text: "world", done: false };
        yield { text: "", done: true };
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(fakeStream());

      const chunks: Array<{ text: string; done: boolean }> = [];
      for await (const chunk of service.chatStream({ conversationId: "c-1", message: "Hi" })) {
        chunks.push(chunk);
      }

      expect(chunks).toHaveLength(3);
      expect(chunks[0].text).toBe("Hello ");
      expect(chunks[1].text).toBe("world");
      expect(chunks[2].done).toBe(true);
    });

    it("forwards live trace chunks without polluting persisted response and attaches final trace on done", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(
        makeConversation({ title: "Custom Stream Title" }),
      );
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user", content: "Add task" }),
      ]);

      const runningTrace: AgentTrace = {
        version: 1,
        routedAgent: "TaskAgent",
        rationale: "Delegated to TaskAgent via RouterAgent",
        crossDomain: false,
        totalDurationMs: 2,
        tools: [
          {
            id: "fc-1",
            toolName: "create_task",
            agentName: "TaskAgent",
            domain: "task",
            access: "write",
            crossDomain: false,
            argsSummary: 'title="Buy milk"',
            status: "running",
            durationMs: 0,
          },
        ],
      };
      const doneTrace: AgentTrace = {
        ...runningTrace,
        totalDurationMs: 14,
        tools: [
          {
            ...runningTrace.tools[0],
            status: "ok",
            resultSummary: '"Buy milk" (pending, normal)',
            durationMs: 11,
          },
        ],
      };

      async function* traceStream() {
        yield { text: "", done: false, trace: runningTrace };
        yield { text: "Created task.", done: false };
        yield { text: "", done: true, trace: doneTrace };
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(traceStream());

      const chunks: Array<{ text: string; done: boolean; trace?: AgentTrace }> = [];
      for await (const chunk of service.chatStream({
        conversationId: "c-1",
        message: "Add task",
      })) {
        chunks.push(chunk);
      }

      await new Promise((r) => setTimeout(r, 10));

      expect(chunks).toEqual([
        { text: "", done: false, conversationId: "c-1", trace: runningTrace },
        { text: "Created task.", done: false, conversationId: "c-1" },
        { text: "", done: true, conversationId: "c-1", trace: doneTrace },
      ]);
      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "model", content: "Created task." }),
      );
      // Custom title preserved in chatStream too
      expect(aiAgent.generateTitle).not.toHaveBeenCalled();
    });

    it("persists the completed assistant reply before yielding done: true", async () => {
      const timeline: string[] = [];
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([
        makeMessage({ role: "user", content: "Hi" }),
      ]);
      vi.mocked(messageRepo.create).mockImplementation(async (input) => {
        timeline.push(`create:${input.role}`);
        return makeMessage({ role: input.role, content: input.content });
      });

      async function* fakeStream() {
        yield { text: "Reply text", done: false };
        yield { text: "", done: true };
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(fakeStream());

      for await (const chunk of service.chatStream({ conversationId: "c-1", message: "Hi" })) {
        timeline.push(chunk.done ? "yield:done" : `yield:${chunk.text}`);
        if (chunk.done) {
          break;
        }
      }

      expect(timeline).toEqual(["create:user", "yield:Reply text", "create:model", "yield:done"]);
      expect(aiAgent.evictSession).not.toHaveBeenCalled();
    });

    it("saves complete response and triggers summarization on 10th total message", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(conversationRepo.touch).mockResolvedValue();

      const nineMessages: Message[] = [];
      for (let i = 0; i < 4; i++) {
        nineMessages.push(makeMessage({ id: `u-${i}`, role: "user", content: `Q${i}` }));
        nineMessages.push(makeMessage({ id: `m-${i}`, role: "model", content: `A${i}` }));
      }
      nineMessages.push(makeMessage({ id: "u-4", role: "user", content: "Q4" }));

      vi.mocked(messageRepo.findByConversationId).mockResolvedValue(nineMessages);
      vi.mocked(messageRepo.create)
        .mockResolvedValueOnce(nineMessages[8])
        .mockResolvedValueOnce(makeMessage({ id: "m-4", role: "model", content: "Full response" }));
      vi.mocked(aiAgent.summarizeConversation).mockResolvedValue("Stream summary");
      vi.mocked(conversationRepo.updateSummary).mockResolvedValue(makeConversation());

      async function* fakeStream() {
        yield { text: "Full response", done: false };
        yield { text: "", done: true };
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(fakeStream());

      for await (const _chunk of service.chatStream({ conversationId: "c-1", message: "Q4" })) {
        // consume
      }

      await new Promise((r) => setTimeout(r, 10));

      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "model", content: "Full response" }),
      );
      expect(aiAgent.summarizeConversation).toHaveBeenCalledTimes(1);
      expect(conversationRepo.updateSummary).toHaveBeenCalledWith("c-1", "Stream summary");
    });

    it("saves partial response on error, evicts session, and re-throws", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);

      async function* failingStream() {
        yield { text: "Partial", done: false };
        throw new Error("Stream died");
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(failingStream());

      const chunks: Array<{ text: string }> = [];
      await expect(async () => {
        for await (const chunk of service.chatStream({ conversationId: "c-1", message: "Hi" })) {
          chunks.push(chunk);
        }
      }).rejects.toThrow("Stream died");

      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "model", content: "Partial" }),
      );
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("does not persist synthetic error message when stream fails before emitting user-visible text", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);

      async function* zeroTextFailStream() {
        yield { text: "<routing-info>TaskAgent</routing-info>\n", done: false };
        throw new Error("Quota exhausted");
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(zeroTextFailStream());

      await expect(async () => {
        for await (const _chunk of service.chatStream({ conversationId: "c-1", message: "Hi" })) {
          // consume
        }
      }).rejects.toThrow("Quota exhausted");

      expect(messageRepo.create).toHaveBeenCalledTimes(1);
      expect(messageRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ role: "user", content: "Hi" }),
      );
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("evicts session and skips model persistence when consumer cancels stream early", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);

      async function* slowStream() {
        yield { text: "Chunk 1", done: false };
        yield { text: "Chunk 2", done: false };
        yield { text: "", done: true };
      }
      vi.mocked(aiAgent.chatStream).mockReturnValue(slowStream());

      for await (const _chunk of service.chatStream({ conversationId: "c-1", message: "Hi" })) {
        break;
      }

      expect(messageRepo.create).toHaveBeenCalledTimes(1);
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });

    it("forwards AbortSignal to aiAgent.chatStream, skips partial persistence on abort, and evicts session", async () => {
      vi.mocked(conversationRepo.findById).mockResolvedValue(makeConversation());
      vi.mocked(messageRepo.create).mockResolvedValue(makeMessage());
      vi.mocked(conversationRepo.touch).mockResolvedValue();
      vi.mocked(messageRepo.findByConversationId).mockResolvedValue([]);

      const ac = new AbortController();
      let seenSignal: AbortSignal | undefined;

      vi.mocked(aiAgent.chatStream).mockImplementation(async function* (_id, _msg, _hist, signal) {
        seenSignal = signal;
        yield { text: "Partial before abort", done: false };
        ac.abort("client disconnected");
        const err = new Error("client disconnected");
        err.name = "AbortError";
        throw err;
      });

      await expect(async () => {
        for await (const _chunk of service.chatStream({
          conversationId: "c-1",
          message: "Hi",
          signal: ac.signal,
        })) {
          // consume
        }
      }).rejects.toMatchObject({ name: "AbortError" });

      expect(seenSignal).toBe(ac.signal);
      expect(messageRepo.create).toHaveBeenCalledTimes(1);
      expect(aiAgent.evictSession).toHaveBeenCalledWith("c-1");
    });
  });
});
