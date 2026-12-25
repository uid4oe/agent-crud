import { z } from "zod";
import type { ConversationService } from "../../domain/index.js";
import { transformTRPCError } from "../middleware/index.js";
import { aiProcedure, publicProcedure, router } from "./trpc.js";
import {
  conversationTitleSchema,
  messageContentSchema,
  searchQuerySchema,
  uuidInputSchema,
  uuidSchema,
} from "./validation.js";

const chatInputSchema = z.object({
  conversationId: uuidSchema,
  message: messageContentSchema,
});

export function createAgentRouter(conversationService: ConversationService) {
  return router({
    createConversation: publicProcedure
      .input(z.object({ title: conversationTitleSchema.optional() }).optional())
      .mutation(async ({ input }) => {
        const conversation = await conversationService.create({
          title: input?.title,
        });
        return conversation.toJSON();
      }),

    getConversation: publicProcedure.input(uuidInputSchema).query(async ({ input }) => {
      const conversation = await conversationService.findById(input.id);
      return conversation ? conversation.toJSON() : null;
    }),

    listConversations: publicProcedure.query(async () => {
      const conversations = await conversationService.list();
      return conversations.map((c) => c.toJSON());
    }),

    searchConversations: publicProcedure
      .input(z.object({ query: searchQuerySchema }))
      .query(async ({ input }) => {
        const conversations = await conversationService.searchConversations(input.query);
        return conversations.map((c) => c.toJSON());
      }),

    updateConversationTitle: publicProcedure
      .input(
        z.object({
          id: uuidSchema,
          title: conversationTitleSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const conversation = await conversationService.updateConversationTitle(
          input.id,
          input.title,
        );
        return conversation.toJSON();
      }),

    deleteConversation: publicProcedure.input(uuidInputSchema).mutation(async ({ input }) => {
      const success = await conversationService.delete({ id: input.id });
      return { success };
    }),

    getMessages: publicProcedure
      .input(z.object({ conversationId: uuidSchema }))
      .query(async ({ input }) => {
        const messages = await conversationService.getMessages({
          conversationId: input.conversationId,
        });
        return messages.map((m) => m.toJSON());
      }),

    editMessage: publicProcedure
      .input(
        z.object({
          id: uuidSchema,
          content: messageContentSchema,
        }),
      )
      .mutation(async ({ input }) => {
        const message = await conversationService.editMessage(input.id, input.content);
        return message.toJSON();
      }),

    deleteMessage: publicProcedure.input(uuidInputSchema).mutation(async ({ input }) => {
      const success = await conversationService.deleteMessage(input.id);
      return { success };
    }),

    chat: aiProcedure.input(chatInputSchema).mutation(async ({ input, signal }) => {
      const result = await conversationService.chat({
        conversationId: input.conversationId,
        message: input.message,
        signal,
      });
      return {
        message: result.response,
        conversationId: result.conversationId,
      };
    }),

    chatStream: aiProcedure.input(chatInputSchema).subscription(async function* ({
      input,
      signal,
    }) {
      try {
        for await (const chunk of conversationService.chatStream({
          conversationId: input.conversationId,
          message: input.message,
          signal,
        })) {
          yield {
            text: chunk.text,
            done: chunk.done,
            conversationId: chunk.conversationId,
            ...(chunk.trace ? { trace: chunk.trace } : {}),
          };
        }
      } catch (error) {
        if (signal?.aborted) {
          return;
        }
        throw transformTRPCError(error);
      }
    }),
  });
}
