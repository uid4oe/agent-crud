import {
  type AgentTrace,
  type AiAgentPort,
  ConversationNotFoundError,
  type HistoryMessage,
  isAbortError,
  KeyedAsyncQueue,
  MessageNotEditableError,
  MessageNotFoundError,
  stripProtocolTags,
} from "../shared/index.js";
import type { Conversation } from "./entities/conversation.entity.js";
import type { Message } from "./entities/message.entity.js";
import type { ConversationRepositoryPort } from "./ports/conversation.repository.port.js";
import type { MessageRepositoryPort } from "./ports/message.repository.port.js";
import type {
  ChatInput,
  ChatOutput,
  ChatStreamChunk,
  CreateConversationInput,
  DeleteConversationInput,
  GetMessagesInput,
} from "./types.js";

const HISTORY_LIMIT = 20;
const SUMMARIZE_THRESHOLD = 10;

export class ConversationService {
  private readonly turnQueue = new KeyedAsyncQueue();

  constructor(
    private readonly conversationRepository: ConversationRepositoryPort,
    private readonly messageRepository: MessageRepositoryPort,
    private readonly aiAgent: AiAgentPort,
  ) {}

  async list(): Promise<Conversation[]> {
    return this.conversationRepository.findAll();
  }

  async findById(id: string): Promise<Conversation | null> {
    return this.conversationRepository.findById(id);
  }

  async create(input: CreateConversationInput = {}): Promise<Conversation> {
    return this.conversationRepository.create({
      title: input.title ?? "New Conversation",
    });
  }

  async delete(input: DeleteConversationInput): Promise<boolean> {
    const deleted = await this.conversationRepository.delete(input.id);
    if (!deleted) {
      throw new ConversationNotFoundError(input.id);
    }

    await this.aiAgent.evictSession?.(input.id);
    return true;
  }

  async getMessages(input: GetMessagesInput): Promise<Message[]> {
    return this.messageRepository.findByConversationId(input.conversationId);
  }

  async updateConversationTitle(id: string, title: string): Promise<Conversation> {
    const conversation = await this.conversationRepository.updateTitle(id, title);
    if (!conversation) {
      throw new ConversationNotFoundError(id);
    }
    return conversation;
  }

  async editMessage(id: string, content: string): Promise<Message> {
    const message = await this.messageRepository.findById(id);
    if (!message) {
      throw new MessageNotFoundError(id);
    }
    if (message.role !== "user") {
      throw new MessageNotEditableError(id);
    }
    const updated = await this.messageRepository.updateContent(id, content);
    if (!updated) {
      throw new MessageNotFoundError(id);
    }
    await this.aiAgent.evictSession?.(message.conversationId);
    return updated;
  }

  async deleteMessage(id: string): Promise<boolean> {
    const message = await this.messageRepository.findById(id);
    if (!message) {
      throw new MessageNotFoundError(id);
    }
    const deleted = await this.messageRepository.deleteMessage(id);
    if (deleted) {
      await this.aiAgent.evictSession?.(message.conversationId);
    }
    return deleted;
  }

  async searchConversations(query: string): Promise<Conversation[]> {
    return this.conversationRepository.search(query);
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    const release = await this.turnQueue.acquire(input.conversationId, input.signal);

    try {
      const { conversation, messages, history } = await this.prepareTurn(
        input.conversationId,
        input.message,
      );

      let aiResponse: string;
      try {
        aiResponse = await this.aiAgent.chat(
          input.conversationId,
          input.message,
          history,
          input.signal,
        );
      } catch (error) {
        await this.safeEvictSession(input.conversationId);
        throw error;
      }

      const savedModelMessage = await this.messageRepository.create({
        conversationId: input.conversationId,
        role: "model",
        content: aiResponse,
      });

      this.schedulePostTurnMaintenance({
        conversationId: input.conversationId,
        conversationTitle: conversation.title,
        messages,
        userMessage: input.message,
        aiResponse,
        savedModelMessage,
      });

      return {
        response: aiResponse,
        conversationId: input.conversationId,
      };
    } finally {
      release();
    }
  }

  async *chatStream(input: ChatInput): AsyncGenerator<ChatStreamChunk, void, unknown> {
    const release = await this.turnQueue.acquire(input.conversationId, input.signal);
    let completed = false;
    let agentInvoked = false;

    try {
      const { conversation, messages, history } = await this.prepareTurn(
        input.conversationId,
        input.message,
      );

      let fullResponse = "";
      let finalTrace: AgentTrace | undefined;

      agentInvoked = true;
      try {
        for await (const chunk of this.aiAgent.chatStream(
          input.conversationId,
          input.message,
          history,
          input.signal,
        )) {
          if (chunk.text) {
            fullResponse += chunk.text;
          }
          if (chunk.trace) {
            finalTrace = chunk.trace;
          }
          if (chunk.done) {
            if (chunk.text) {
              yield {
                text: chunk.text,
                done: false,
                conversationId: input.conversationId,
              };
            }
            continue;
          }
          if (chunk.text || chunk.trace) {
            yield {
              text: chunk.text,
              done: false,
              conversationId: input.conversationId,
              ...(chunk.trace ? { trace: chunk.trace } : {}),
            };
          }
        }
      } catch (error) {
        if (
          !input.signal?.aborted &&
          !isAbortError(error) &&
          stripProtocolTags(fullResponse).length > 0
        ) {
          await this.messageRepository
            .create({ conversationId: input.conversationId, role: "model", content: fullResponse })
            .catch(() => {});
        }
        throw error;
      }

      // Persist the complete AI response before emitting done: true so client refetches see the saved reply
      let savedModelMessage: Message | undefined;
      if (fullResponse) {
        savedModelMessage = await this.messageRepository.create({
          conversationId: input.conversationId,
          role: "model",
          content: fullResponse,
        });
      }

      this.schedulePostTurnMaintenance({
        conversationId: input.conversationId,
        conversationTitle: conversation.title,
        messages,
        userMessage: input.message,
        aiResponse: fullResponse,
        savedModelMessage,
      });

      completed = true;

      yield {
        text: "",
        done: true,
        conversationId: input.conversationId,
        ...(finalTrace ? { trace: finalTrace } : {}),
      };
    } finally {
      if (agentInvoked && !completed) {
        await this.safeEvictSession(input.conversationId);
      }
      release();
    }
  }

  private async prepareTurn(
    conversationId: string,
    userMessage: string,
  ): Promise<{
    conversation: Conversation;
    messages: Message[];
    history: HistoryMessage[];
  }> {
    const conversation = await this.conversationRepository.findById(conversationId);
    if (!conversation) {
      throw new ConversationNotFoundError(conversationId);
    }

    await this.messageRepository.create({
      conversationId,
      role: "user",
      content: userMessage,
    });
    await this.conversationRepository.touch(conversationId);

    const messages = await this.messageRepository.findByConversationId(conversationId);
    const history = this.buildHistory(messages, conversation.summary);

    return { conversation, messages, history };
  }

  private schedulePostTurnMaintenance(params: {
    conversationId: string;
    conversationTitle: string | null;
    messages: Message[];
    userMessage: string;
    aiResponse: string;
    savedModelMessage?: Message;
  }): void {
    const {
      conversationId,
      conversationTitle,
      messages,
      userMessage,
      aiResponse,
      savedModelMessage,
    } = params;

    if (messages.length <= 1 && this.shouldAutoGenerateTitle(conversationTitle)) {
      this.generateAndSetTitle(conversationId, userMessage, aiResponse).catch(() => {});
    }

    // Count messages after saving the model reply so periodic summarization fires on alternating turns
    const messagesAfterReply = savedModelMessage ? [...messages, savedModelMessage] : messages;
    if (messagesAfterReply.length > 0 && messagesAfterReply.length % SUMMARIZE_THRESHOLD === 0) {
      this.summarizeAndStore(conversationId, messagesAfterReply).catch(() => {});
    }
  }

  private async safeEvictSession(conversationId: string): Promise<void> {
    try {
      await this.aiAgent.evictSession?.(conversationId);
    } catch {
      // Never mask original stream error or cancellation during session cleanup
    }
  }

  private shouldAutoGenerateTitle(title: string | null): boolean {
    return !title || title === "New Conversation";
  }

  private buildHistory(messages: Message[], summary?: string | null): HistoryMessage[] {
    const history: HistoryMessage[] = [];

    if (summary?.trim()) {
      history.push({
        role: "system",
        content: `Previous conversation summary: ${summary.trim()}`,
      });
    }

    // Use last N messages as history (exclude the most recent user message which is already being sent)
    const relevantMessages = messages.slice(-HISTORY_LIMIT - 1, -1);
    for (const m of relevantMessages) {
      const content = stripProtocolTags(m.toJSON().content);
      if (!content) continue;
      const last = history[history.length - 1];
      if (last && last.role === m.role && (m.role === "user" || m.role === "model")) {
        last.content = `${last.content}\n\n${content}`;
      } else {
        history.push({ role: m.role, content });
      }
    }

    return history;
  }

  private async generateAndSetTitle(
    conversationId: string,
    userMessage: string,
    aiResponse: string,
  ): Promise<void> {
    try {
      const title = await this.aiAgent.generateTitle(userMessage, aiResponse);
      await this.conversationRepository.updateTitle(conversationId, title);
    } catch {
      const title = userMessage.slice(0, 50) + (userMessage.length > 50 ? "..." : "");
      await this.conversationRepository.updateTitle(conversationId, title).catch(() => {});
    }
  }

  private async summarizeAndStore(conversationId: string, messages: Message[]): Promise<void> {
    try {
      const concatenated = messages
        .map((m) => `${m.role}: ${stripProtocolTags(m.toJSON().content)}`)
        .join("\n");
      const summary = await this.aiAgent.summarizeConversation(concatenated);
      if (summary) {
        await this.conversationRepository.updateSummary(conversationId, summary);
      }
    } catch {
      // Non-critical, ignore
    }
  }
}
