import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "backend";
import type { GoalStatus, NoteCategory, TaskPriority, TaskStatus } from "../types";
import { DEFAULT_DEMO_CHUNK_DELAY_MS, type DemoStreamChunk } from "./agent-engine/constants";
import { loadAgentEngine } from "./agent-engine/loader";
import {
  type CreateGoalInput,
  type CreateNoteInput,
  type CreateTaskInput,
  type DemoStore,
  getDemoStore,
  type ListGoalsInput,
  type ListNotesInput,
  type ListTasksInput,
  type UpdateGoalInput,
  type UpdateNoteInput,
  type UpdateTaskInput,
} from "./demo-store";

export type { DemoStreamChunk };

export interface DemoLinkOptions {
  store?: DemoStore;
  chunkDelayMs?: number;
}

function dispatchProcedure(
  store: DemoStore,
  path: string,
  input: unknown,
  isActive: () => boolean,
): unknown {
  const payload = (input ?? {}) as Record<string, unknown>;

  switch (path) {
    // Tasks
    case "task.list":
      return store.listTasks(input as ListTasksInput | undefined);
    case "task.getById":
      return store.getTaskById(String(payload.id));
    case "task.search":
      return store.searchTasks(
        String(payload.query ?? ""),
        payload.status as TaskStatus | undefined,
      );
    case "task.create":
      return store.createTask(input as CreateTaskInput);
    case "task.update":
      return store.updateTask(input as UpdateTaskInput);
    case "task.delete":
      return store.deleteTask(String(payload.id));
    case "task.bulkUpdate":
      return store.bulkUpdateTasks(payload.ids as string[], {
        status: payload.status as TaskStatus | undefined,
        priority: payload.priority as TaskPriority | undefined,
        dueDate: payload.dueDate as string | null | undefined,
        tags: payload.tags as string[] | undefined,
      });
    case "task.bulkDelete":
      return store.bulkDeleteTasks(payload.ids as string[]);

    // Notes
    case "note.list":
      return store.listNotes(input as ListNotesInput | undefined);
    case "note.getById":
      return store.getNoteById(String(payload.id));
    case "note.search":
      return store.searchNotes(
        String(payload.query ?? ""),
        payload.category as NoteCategory | undefined,
      );
    case "note.create":
      return store.createNote(input as CreateNoteInput);
    case "note.update":
      return store.updateNote(input as UpdateNoteInput);
    case "note.delete":
      return store.deleteNote(String(payload.id));
    case "note.getAllTags":
      return store.getAllNoteTags();
    case "note.bulkUpdate":
      return store.bulkUpdateNotes(payload.ids as string[], {
        category: payload.category as NoteCategory | undefined,
      });
    case "note.bulkDelete":
      return store.bulkDeleteNotes(payload.ids as string[]);

    // Goals
    case "goal.list":
      return store.listGoals(input as ListGoalsInput | undefined);
    case "goal.getById":
      return store.getGoalById(String(payload.id));
    case "goal.search":
      return store.searchGoals(
        String(payload.query ?? ""),
        payload.status as GoalStatus | undefined,
      );
    case "goal.create":
      return store.createGoal(input as CreateGoalInput);
    case "goal.update":
      return store.updateGoal(input as UpdateGoalInput);
    case "goal.delete":
      return store.deleteGoal(String(payload.id));
    case "goal.toggleMilestone":
      return store.toggleMilestone(String(payload.goalId), String(payload.milestoneId));
    case "goal.bulkDelete":
      return store.bulkDeleteGoals(payload.ids as string[]);

    // Agent / Conversations / Messages
    case "agent.createConversation":
      return store.createConversation(payload.title as string | undefined);
    case "agent.getConversation":
      return store.getConversation(String(payload.id));
    case "agent.listConversations":
      return store.listConversations();
    case "agent.searchConversations":
      return store.searchConversations(String(payload.query ?? ""));
    case "agent.updateConversationTitle":
      return store.updateConversationTitle(String(payload.id), String(payload.title ?? ""));
    case "agent.deleteConversation":
      return store.deleteConversation(String(payload.id));
    case "agent.getMessages":
      return store.getMessages(String(payload.conversationId));
    case "agent.editMessage":
      return store.editMessage(String(payload.id), String(payload.content ?? ""));
    case "agent.deleteMessage":
      return store.deleteMessage(String(payload.id));
    case "agent.chat": {
      const conversationId = String(payload.conversationId);
      const message = String(payload.message ?? "");
      return loadAgentEngine().then(({ executeAgentTurn }) => {
        if (!isActive()) return undefined;
        const turn = executeAgentTurn(store, conversationId, message);
        return {
          message: turn.fullContent,
          conversationId: turn.conversationId,
        };
      });
    }

    default:
      throw new Error(`Unsupported demo tRPC procedure: ${path}`);
  }
}

/**
 * Terminating tRPC link that routes every query, mutation, and `agent.chatStream`
 * subscription through the local `DemoStore` and lazy-loaded multi-agent engine
 * with zero network calls.
 */
export function createDemoLink(options: DemoLinkOptions = {}): TRPCLink<AppRouter> {
  const resolveStore = () => options.store ?? getDemoStore();
  const chunkDelayMs = options.chunkDelayMs ?? DEFAULT_DEMO_CHUNK_DELAY_MS;

  return () => {
    return ({ op }) => {
      const store = resolveStore();
      if (op.type === "subscription") {
        return observable((observer) => {
          if (op.path !== "agent.chatStream") {
            observer.error(
              TRPCClientError.from(new Error(`Unsupported demo subscription: ${op.path}`)),
            );
            return () => {};
          }

          const input = (op.input ?? {}) as { conversationId?: string; message?: string };
          if (!input.conversationId || !input.message?.trim()) {
            observer.error(
              TRPCClientError.from(new Error("conversationId and message are required")),
            );
            return () => {};
          }

          const conversationId = input.conversationId;
          const message = input.message;
          let unsubscribed = false;
          let unsubscribeDeleted: (() => void) | null = null;
          let unsubscribeReset: (() => void) | null = null;
          let cancelStream: () => void = () => {};

          const detachListeners = () => {
            if (unsubscribeDeleted) {
              unsubscribeDeleted();
              unsubscribeDeleted = null;
            }
            if (unsubscribeReset) {
              unsubscribeReset();
              unsubscribeReset = null;
            }
          };

          observer.next({
            result: { type: "started" },
            context: op.context,
          });

          unsubscribeDeleted = store.subscribeConversationDeleted((deletedId) => {
            if (deletedId !== conversationId || unsubscribed) return;
            unsubscribed = true;
            detachListeners();
            cancelStream();
            observer.complete();
          });

          unsubscribeReset = store.subscribeReset(() => {
            if (unsubscribed) return;
            unsubscribed = true;
            detachListeners();
            cancelStream();
            observer.complete();
          });

          void loadAgentEngine()
            .then(({ streamAgentTurn }) => {
              if (unsubscribed) return;
              cancelStream = streamAgentTurn(store, conversationId, message, {
                chunkDelayMs,
                onChunk: (chunk: DemoStreamChunk) => {
                  if (unsubscribed) return;
                  observer.next({
                    result: { type: "data", data: chunk },
                    context: op.context,
                  });
                },
                onComplete: () => {
                  if (unsubscribed) return;
                  unsubscribed = true;
                  detachListeners();
                  observer.next({
                    result: { type: "stopped" },
                    context: op.context,
                  });
                  observer.complete();
                },
                onError: (err) => {
                  if (unsubscribed) return;
                  unsubscribed = true;
                  detachListeners();
                  observer.error(TRPCClientError.from(err));
                },
              });
            })
            .catch((err: unknown) => {
              if (unsubscribed) return;
              unsubscribed = true;
              detachListeners();
              observer.error(
                TRPCClientError.from(err instanceof Error ? err : new Error(String(err))),
              );
            });

          return () => {
            unsubscribed = true;
            detachListeners();
            cancelStream();
          };
        });
      }

      return observable((observer) => {
        let active = true;

        Promise.resolve()
          .then(() => dispatchProcedure(store, op.path, op.input, () => active))
          .then((data) => {
            if (!active) return;
            observer.next({
              result: { type: "data", data },
              context: op.context,
            });
            observer.complete();
          })
          .catch((err: unknown) => {
            if (!active) return;
            observer.error(
              TRPCClientError.from(err instanceof Error ? err : new Error(String(err))),
            );
          });

        return () => {
          active = false;
        };
      });
    };
  };
}
