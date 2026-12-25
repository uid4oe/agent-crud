import {
  createEvent,
  type Event,
  getFunctionCalls,
  getFunctionResponses,
  InMemoryRunner,
  isFinalResponse,
  StreamingMode,
} from "@google/adk";
import type { Content, Part } from "@google/genai";
import { GoogleGenAI } from "@google/genai";
import type { Langfuse } from "langfuse";
import {
  type AiAgentPort,
  createAbortError,
  type HistoryMessage,
  isAbortError,
  KeyedAsyncQueue,
  type StreamChunk,
  StreamingProtocolTagSanitizer,
  sanitizeModelProse,
  stripProtocolTags,
} from "../../../domain/index.js";
import type { Config } from "../../config/types.js";
import type { Logger } from "../../logging/index.js";
import { getLangfuse } from "../observability/index.js";
import { withTimeout } from "./agent-timeout.js";
import { createRootAgent } from "./agents/root-agent.factory.js";
import {
  AgentTraceTracker,
  collectCards,
  formatAgentTrace,
  formatCards,
  formatRoutingInfo,
  type LangfuseTraceLike,
  redactSecrets,
} from "./entity-card.collector.js";
import type { AdkAgentAdapterConfig, EntityCard } from "./types.js";

/** Max idle time (ms) waiting for the next event from ADK. */
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;

/** Max total wall-clock time (ms) for a single chat() or chatStream() call. */
const DEFAULT_TOTAL_TIMEOUT_MS = 60_000;

/** Max time (ms) for auxiliary title / summary generation calls. */
const AUX_CALL_TIMEOUT_MS = 10_000;

/** Default bounded session cache limits to prevent unbounded memory growth. */
const DEFAULT_MAX_SESSIONS = 200;
const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000;

const FALLBACK_MESSAGE = "I'm sorry, I wasn't able to process that request. Please try again.";

function hasPriorTurns(history?: HistoryMessage[]): boolean {
  return Boolean(history?.some((msg) => msg.role === "user" || msg.role === "model"));
}

function deduplicateFinalText(turnText: string, finalText: string): string {
  if (!turnText) return finalText;
  if (finalText === turnText) return "";
  if (finalText.startsWith(turnText)) return finalText.slice(turnText.length);
  if (turnText.endsWith(finalText)) return "";

  const normTurn = turnText.trim();
  const normFinal = finalText.trim();
  if (!normTurn) return finalText;
  if (normFinal === normTurn) return "";
  if (normTurn.replace(/\s+/g, " ") === normFinal.replace(/\s+/g, " ")) return "";
  if (normTurn.endsWith(normFinal)) return "";
  if (normFinal.startsWith(normTurn)) {
    const idx = finalText.indexOf(normTurn);
    if (idx >= 0) {
      return finalText.slice(idx + normTurn.length);
    }
  }

  return finalText;
}

async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class AdkAgentAdapter implements AiAgentPort {
  private readonly runner: Pick<InMemoryRunner, "runAsync" | "sessionService">;
  private readonly logger: Logger;
  private readonly appName = "agent-crud";
  private readonly userId = "default-user";
  private readonly genai: Pick<GoogleGenAI, "models">;
  private readonly model: string;
  private readonly langfuseConfig?: Config["langfuse"];
  private readonly langfuseOverride?: Langfuse | null;
  private readonly idleTimeoutMs: number;
  private readonly totalTimeoutMs: number;
  private readonly maxSessions: number;
  private readonly sessionTtlMs: number;
  private readonly sessionLastAccess = new Map<string, number>();
  private readonly sessionQueue = new KeyedAsyncQueue();

  constructor(config: AdkAgentAdapterConfig, logger: Logger) {
    this.logger = logger.child({ component: "AdkAgentAdapter" });
    this.model = config.model;
    this.langfuseConfig = config.langfuseConfig;
    this.langfuseOverride = config.langfuse;
    this.idleTimeoutMs = config.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.totalTimeoutMs = config.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    this.maxSessions = config.maxSessions ?? DEFAULT_MAX_SESSIONS;
    this.sessionTtlMs = config.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;

    if (config.apiKey) {
      process.env.GOOGLE_GENAI_API_KEY = config.apiKey;
    }

    this.genai = config.genai ?? new GoogleGenAI({ apiKey: config.apiKey });

    if (config.runner) {
      this.runner = config.runner;
    } else {
      const rootAgent = createRootAgent({
        taskService: config.taskService,
        noteService: config.noteService,
        goalService: config.goalService,
        model: config.model,
        routerModel: config.routerModel,
      });

      this.runner = new InMemoryRunner({
        agent: rootAgent,
        appName: this.appName,
      });
    }
  }

  async chat(
    sessionId: string,
    userMessage: string,
    history?: HistoryMessage[],
    signal?: AbortSignal,
  ): Promise<string> {
    const release = await this.sessionQueue.acquire(sessionId, signal);

    try {
      return await this.withTracing(
        "adk-chat",
        sessionId,
        userMessage,
        async (eventStream, langfuseTrace) => {
          let finalText = "";
          const cards: EntityCard[] = [];
          const tracker = new AgentTraceTracker({
            isFollowUp: hasPriorTurns(history),
            langfuseTrace,
          });

          try {
            for await (const event of eventStream) {
              collectCards(event, cards);
              tracker.processEvent(event);
              if (isFinalResponse(event)) {
                const text = this.extractText(event);
                if (text) finalText = sanitizeModelProse(text);
              }
            }
          } catch (error) {
            tracker.abort(signal?.aborted || isAbortError(error) ? "Stream cancelled" : error);
            throw error;
          }

          if (!finalText.trim() && cards.length === 0) {
            this.logger.warn("ADK returned empty response", {
              userMessage: redactSecrets(userMessage),
            });
            finalText = FALLBACK_MESSAGE;
          } else if (!finalText.trim() && cards.length > 0) {
            finalText = "Done!";
          }

          const routingAgent = tracker.routedAgent;
          if (routingAgent) {
            finalText = `${formatRoutingInfo(routingAgent)}\n${finalText}`;
          }

          if (cards.length > 0) {
            finalText += `\n${formatCards(cards)}`;
          }

          const finalTrace = tracker.finalize();
          finalText += formatAgentTrace(finalTrace);

          return finalText;
        },
        history,
        signal,
      );
    } finally {
      release();
    }
  }

  async *chatStream(
    sessionId: string,
    userMessage: string,
    history?: HistoryMessage[],
    signal?: AbortSignal,
  ): AsyncGenerator<StreamChunk, void, unknown> {
    const release = await this.sessionQueue.acquire(sessionId, signal);

    let trace: ReturnType<Langfuse["trace"]> | undefined;
    let tracker: AgentTraceTracker | undefined;
    let completed = false;
    let errored = false;

    try {
      const prepared = await this.prepareRun(
        "adk-chat-stream",
        sessionId,
        userMessage,
        history,
        true,
        signal,
      );
      trace = prepared.trace;
      const { eventStream } = prepared;

      tracker = new AgentTraceTracker({
        isFollowUp: hasPriorTurns(history),
        langfuseTrace: trace as LangfuseTraceLike | undefined,
      });

      let rawText = "";
      let turnRawText = "";
      let needsTurnSeparator = false;
      let fullResponse = "";
      const cards: EntityCard[] = [];
      let routingInfoSent = false;
      const proseSanitizer = new StreamingProtocolTagSanitizer();

      const nextRoutingTag = (): string | null => {
        const routingAgent = tracker!.routedAgent;
        if (routingAgent && !routingInfoSent) {
          const routingTag = `${formatRoutingInfo(routingAgent)}\n`;
          fullResponse += routingTag;
          routingInfoSent = true;
          return routingTag;
        }
        return null;
      };

      const toProseChunks = (safeText: string): StreamChunk[] => {
        if (!safeText) return [];
        const emitted: StreamChunk[] = [];
        const routingTag = nextRoutingTag();
        if (routingTag) {
          emitted.push({ text: routingTag, done: false });
        }
        const chunkText =
          needsTurnSeparator && !/^\s/.test(safeText) ? `\n\n${safeText}` : safeText;
        needsTurnSeparator = false;
        rawText += chunkText;
        fullResponse += chunkText;
        emitted.push({ text: chunkText, done: false });
        return emitted;
      };

      for await (const event of eventStream) {
        collectCards(event, cards);
        const traceChanged = tracker.processEvent(event);
        if (traceChanged) {
          yield { text: "", done: false, trace: tracker.snapshot() };
        }

        const hasToolParts =
          getFunctionCalls(event).length > 0 || getFunctionResponses(event).length > 0;
        if (hasToolParts) {
          yield* toProseChunks(proseSanitizer.flush());
          if (turnRawText.length > 0) {
            turnRawText = "";
            if (rawText.length > 0 && !/\s$/.test(rawText)) {
              needsTurnSeparator = true;
            }
          }
          continue;
        }

        const text = this.extractText(event);
        if (!text) continue;

        const emitText = isFinalResponse(event) ? deduplicateFinalText(turnRawText, text) : text;
        if (!emitText) continue;

        turnRawText += emitText;
        yield* toProseChunks(proseSanitizer.push(emitText));
      }

      yield* toProseChunks(proseSanitizer.flush());

      if (!rawText.trim() && cards.length === 0) {
        this.logger.warn("ADK stream returned empty response", {
          userMessage: redactSecrets(userMessage),
        });
        const routingTag = nextRoutingTag();
        if (routingTag) {
          yield { text: routingTag, done: false };
        }
        rawText = FALLBACK_MESSAGE;
        fullResponse += FALLBACK_MESSAGE;
        yield { text: FALLBACK_MESSAGE, done: false };
      } else if (!rawText.trim() && cards.length > 0) {
        const routingTag = nextRoutingTag();
        if (routingTag) {
          yield { text: routingTag, done: false };
        }
        rawText = "Done!";
        fullResponse += "Done!";
        yield { text: "Done!", done: false };
      }

      if (cards.length > 0) {
        const cardText = `\n${formatCards(cards)}`;
        fullResponse += cardText;
        yield { text: cardText, done: false };
      }

      const finalTrace = tracker.finalize();
      const traceText = formatAgentTrace(finalTrace);
      fullResponse += traceText;
      yield { text: traceText, done: false };

      trace?.update({
        output: redactSecrets(fullResponse),
        metadata: {
          streaming: true,
          routedAgent: finalTrace.routedAgent,
          crossDomain: finalTrace.crossDomain,
          toolCount: finalTrace.tools.length,
        },
      });
      completed = true;

      yield { text: "", done: true, trace: finalTrace };
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        tracker?.abort("Stream cancelled");
        this.logger.info("ADK chat stream cancelled", { sessionId });
        throw error;
      }

      errored = true;
      tracker?.abort(error);
      this.logger.error("ADK chat stream failed", error as Error, {
        userMessage: redactSecrets(userMessage),
      });
      trace?.update({
        output: { error: error instanceof Error ? redactSecrets(error.message) : "Unknown error" },
        tags: ["error"],
      });
      throw error;
    } finally {
      if (!completed && !errored) {
        tracker?.abort("Stream cancelled");
        trace?.update({
          output: { cancelled: true },
          tags: ["cancelled"],
        });
      }
      this.scheduleLangfuseFlush();
      release();
    }
  }

  async evictSession(sessionId: string): Promise<void> {
    this.sessionLastAccess.delete(sessionId);
    await this.runner.sessionService
      .deleteSession({
        appName: this.appName,
        userId: this.userId,
        sessionId,
      })
      .catch(() => {});
  }

  async generateTitle(userMessage: string, aiResponse: string): Promise<string> {
    const cleanUserMessage = stripProtocolTags(userMessage) || userMessage;
    const cleanAiResponse = stripProtocolTags(aiResponse);

    try {
      const response = await raceWithTimeout(
        this.genai.models.generateContent({
          model: this.model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Generate a concise 3-6 word title for this conversation. Return ONLY the title text, nothing else.\n\nUser: ${cleanUserMessage}\nAssistant: ${cleanAiResponse.slice(0, 200)}`,
                },
              ],
            },
          ],
          config: {
            maxOutputTokens: 20,
          },
        }),
        AUX_CALL_TIMEOUT_MS,
        "Title generation timed out",
      );

      const title = response.text?.trim();
      if (title && title.length > 0 && title.length <= 100) {
        return title;
      }
      return cleanUserMessage.slice(0, 50) + (cleanUserMessage.length > 50 ? "..." : "");
    } catch (error) {
      this.logger.warn("Failed to generate title", { error: String(error) });
      return cleanUserMessage.slice(0, 50) + (cleanUserMessage.length > 50 ? "..." : "");
    }
  }

  async summarizeConversation(messages: string): Promise<string> {
    const cleanMessages = stripProtocolTags(messages);

    try {
      const response = await raceWithTimeout(
        this.genai.models.generateContent({
          model: this.model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `Summarize this conversation in 2-3 sentences. Focus on the key topics discussed and any actions taken.\n\n${cleanMessages.slice(-4000)}`,
                },
              ],
            },
          ],
          config: {
            maxOutputTokens: 150,
          },
        }),
        AUX_CALL_TIMEOUT_MS,
        "Summarization timed out",
      );

      return response.text?.trim() ?? "";
    } catch (error) {
      this.logger.warn("Failed to summarize conversation", { error: String(error) });
      return "";
    }
  }

  // ---------------------------------------------------------------------------
  // Shared helpers
  // ---------------------------------------------------------------------------

  private resolveLangfuse(): Langfuse | null {
    if (this.langfuseOverride !== undefined) {
      return this.langfuseOverride;
    }
    return getLangfuse(this.logger, this.langfuseConfig);
  }

  private async prepareRun(
    traceName: string,
    sessionId: string,
    userMessage: string,
    history?: HistoryMessage[],
    streaming = false,
    signal?: AbortSignal,
  ) {
    const { userId } = await this.getOrCreateSession(sessionId);

    let effectiveUserMessage = userMessage;
    if (history && history.length > 0) {
      const contextPrefix = await this.hydrateSession(sessionId, userId, history);
      if (contextPrefix) {
        effectiveUserMessage = `${contextPrefix}\n\n${userMessage}`;
      }
    }

    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const langfuse = this.resolveLangfuse();
    const trace = langfuse?.trace({
      name: traceName,
      input: { userMessage: redactSecrets(userMessage) },
      metadata: { sessionId, streaming },
    });

    const userContent: Content = { role: "user", parts: [{ text: effectiveUserMessage }] };

    const runParams = streaming
      ? {
          userId,
          sessionId,
          newMessage: userContent,
          runConfig: { streamingMode: StreamingMode.SSE },
        }
      : { userId, sessionId, newMessage: userContent };

    const eventStream = withTimeout(
      this.runner.runAsync(runParams),
      this.idleTimeoutMs,
      this.totalTimeoutMs,
      signal,
    );

    return { trace, eventStream };
  }

  private async withTracing(
    traceName: string,
    sessionId: string,
    userMessage: string,
    fn: (eventStream: AsyncGenerator<Event>, langfuseTrace?: LangfuseTraceLike) => Promise<string>,
    history?: HistoryMessage[],
    signal?: AbortSignal,
  ): Promise<string> {
    const { trace, eventStream } = await this.prepareRun(
      traceName,
      sessionId,
      userMessage,
      history,
      false,
      signal,
    );

    try {
      const result = await fn(eventStream, trace as LangfuseTraceLike | undefined);
      trace?.update({ output: redactSecrets(result) });
      return result;
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        this.logger.info(`${traceName} cancelled`, { sessionId });
        trace?.update({
          output: { cancelled: true },
          tags: ["cancelled"],
        });
        throw error;
      }
      this.logger.error(`${traceName} failed`, error as Error, {
        userMessage: redactSecrets(userMessage),
      });
      trace?.update({
        output: { error: error instanceof Error ? redactSecrets(error.message) : "Unknown error" },
        tags: ["error"],
      });
      throw error;
    } finally {
      this.scheduleLangfuseFlush();
    }
  }

  private async getOrCreateSession(
    sessionId: string,
  ): Promise<{ userId: string; sessionId: string }> {
    const userId = this.userId;
    const now = Date.now();

    await this.evictExpiredSessions(userId, now);

    const existing = await this.runner.sessionService.getSession({
      appName: this.appName,
      userId,
      sessionId,
    });

    if (!existing) {
      await this.runner.sessionService.createSession({
        appName: this.appName,
        userId,
        sessionId,
      });
    }

    // Touch LRU order
    this.sessionLastAccess.delete(sessionId);
    this.sessionLastAccess.set(sessionId, now);

    await this.evictOverflowSessions(userId, sessionId);

    return { userId, sessionId };
  }

  private async evictExpiredSessions(userId: string, now: number): Promise<void> {
    for (const [id, lastAccess] of this.sessionLastAccess.entries()) {
      if (now - lastAccess <= this.sessionTtlMs) {
        break;
      }
      this.sessionLastAccess.delete(id);
      await this.runner.sessionService
        .deleteSession({ appName: this.appName, userId, sessionId: id })
        .catch(() => {});
    }
  }

  private async evictOverflowSessions(userId: string, activeSessionId: string): Promise<void> {
    while (this.sessionLastAccess.size > this.maxSessions) {
      const oldestId = this.sessionLastAccess.keys().next().value;
      if (!oldestId || oldestId === activeSessionId) {
        break;
      }
      this.sessionLastAccess.delete(oldestId);
      await this.runner.sessionService
        .deleteSession({ appName: this.appName, userId, sessionId: oldestId })
        .catch(() => {});
    }
  }

  /**
   * Hydrate a fresh ADK session with prior persisted turns via `appendEvent`
   * without re-executing live LLM or tool calls through `runner.runAsync`.
   * Returns any unattached context preamble that should precede the current user turn.
   */
  private async hydrateSession(
    sessionId: string,
    userId: string,
    history: HistoryMessage[],
  ): Promise<string> {
    const session = await this.runner.sessionService.getSession({
      appName: this.appName,
      userId,
      sessionId,
    });

    if (!session || (session.events && session.events.length > 0)) {
      return "";
    }

    const systemParts: string[] = [];
    const turns: Array<{ role: "user" | "model"; content: string }> = [];

    for (const msg of history) {
      const content = msg.content.trim();
      if (!content) continue;

      if (msg.role === "system") {
        systemParts.push(content);
        continue;
      }

      if (msg.role !== "user" && msg.role !== "model") {
        continue;
      }

      const last = turns[turns.length - 1];
      if (last && last.role === msg.role) {
        last.content = `${last.content}\n\n${content}`;
      } else {
        turns.push({ role: msg.role, content });
      }
    }

    let systemPreamble = systemParts.join("\n");
    const prefixParts: string[] = [];

    if (turns.length > 0 && turns[0].role === "model") {
      if (systemPreamble) {
        turns.unshift({ role: "user", content: `[Conversation context]\n${systemPreamble}` });
        systemPreamble = "";
      } else {
        turns.shift();
      }
    }

    if (systemPreamble) {
      if (turns.length > 0 && turns[0].role === "user") {
        turns[0].content = `[Conversation context]\n${systemPreamble}\n\n${turns[0].content}`;
      } else {
        prefixParts.push(`[Conversation context]\n${systemPreamble}`);
      }
    }

    // Avoid leaving a trailing user turn immediately before the new user message
    if (turns.length > 0 && turns[turns.length - 1].role === "user") {
      const trailingUser = turns.pop()!;
      prefixParts.push(trailingUser.content);
    }

    const invocationId = `hydrate-${sessionId}`;
    for (const turn of turns) {
      const event = createEvent({
        invocationId,
        author: turn.role === "user" ? "user" : "RouterAgent",
        content: {
          role: turn.role,
          parts: [{ text: turn.content }],
        },
      });
      await this.runner.sessionService.appendEvent({ session, event });
    }

    return prefixParts.join("\n\n");
  }

  private extractText(event: Event): string {
    if (!event.content?.parts) return "";

    return event.content.parts
      .filter((p: Part) => "text" in p && Boolean(p.text) && !p.thought)
      .map((p: Part) => p.text!)
      .join("");
  }

  private scheduleLangfuseFlush(): void {
    const langfuse = this.resolveLangfuse();
    if (!langfuse) return;

    void langfuse.flushAsync().catch((err) => {
      this.logger.warn("Langfuse flush failed", { error: String(err) });
    });
  }
}
