import { type Event, getFunctionCalls, getFunctionResponses } from "@google/adk";
import {
  type AgentTrace,
  type AgentTraceDomain,
  type AgentTraceToolAccess,
  type AgentTraceToolCall,
  redactSecrets,
} from "../../../domain/index.js";
import type { EntityCard } from "./types.js";

export { redactSecrets };

/** Known specialist sub-agent names for routing info extraction. */
const SPECIALIST_AGENTS = new Set(["TaskAgent", "NoteAgent", "GoalAgent"]);

/** All known agent names including the root router. */
const KNOWN_AGENTS = new Set(["RouterAgent", "TaskAgent", "NoteAgent", "GoalAgent"]);

const DEFAULT_SUMMARY_MAX_LENGTH = 140;

const SENSITIVE_KEY_RE =
  /(?:password|passwd|secret|token|api[-_]?key|authorization|cookie|credential|private[-_]?key)/i;

const PRIORITY_ARG_KEYS = [
  "title",
  "query",
  "id",
  "goalId",
  "milestoneId",
  "ids",
  "status",
  "priority",
  "category",
  "tag",
  "tags",
  "dueDate",
  "targetDate",
  "milestones",
] as const;

function isSpecialistAgent(agentName: string | null | undefined): boolean {
  return Boolean(agentName && SPECIALIST_AGENTS.has(agentName));
}

function extractTransferTarget(event: Event): string | null {
  const actionTarget = event.actions?.transferToAgent;
  if (actionTarget && SPECIALIST_AGENTS.has(actionTarget)) {
    return actionTarget;
  }

  for (const call of getFunctionCalls(event)) {
    if (call.name !== "transfer_to_agent") continue;
    const args = call.args;
    if (!isPlainRecord(args)) continue;
    const candidate =
      typeof args.agent_name === "string"
        ? args.agent_name
        : typeof args.agentName === "string"
          ? args.agentName
          : null;
    if (candidate && SPECIALIST_AGENTS.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Extract routing info (which agent handled the request) from an ADK event.
 * Prefers a specialist sub-agent when a transfer from RouterAgent is present.
 */
export function extractRoutingAgent(event: Event): string | null {
  const transferTarget = extractTransferTarget(event);
  if (transferTarget) return transferTarget;

  const author = event.author;
  if (author && KNOWN_AGENTS.has(author)) return author;
  return null;
}

/**
 * Resolve the active routed agent across events, upgrading from RouterAgent
 * to a specialist sub-agent when delegation occurs.
 */
export function resolveRoutingAgent(current: string | null, event: Event): string | null {
  const extracted = extractRoutingAgent(event);
  if (!extracted) return current;
  if (!current) return extracted;
  if (current === "RouterAgent" && isSpecialistAgent(extracted)) {
    return extracted;
  }
  return current;
}

/** Format routing info as a tag the frontend can parse. */
export function formatRoutingInfo(agentName: string): string {
  return `<routing-info>${agentName}</routing-info>`;
}

/** Format structured agent execution trace as an inline protocol tag. */
export function formatAgentTrace(trace: AgentTrace): string {
  return `\n<agent-trace>${JSON.stringify(trace)}</agent-trace>`;
}

/** Classify which domain a tool belongs to. */
export function classifyToolDomain(toolName: string): AgentTraceDomain {
  const lower = toolName.toLowerCase();
  if (lower.includes("task")) return "task";
  if (lower.includes("note") || lower === "get_all_tags") return "note";
  if (lower.includes("goal") || lower.includes("milestone")) return "goal";
  return "router";
}

/** Classify which domain an agent owns. */
export function classifyAgentDomain(agentName: string): AgentTraceDomain {
  switch (agentName) {
    case "TaskAgent":
      return "task";
    case "NoteAgent":
      return "note";
    case "GoalAgent":
      return "goal";
    default:
      return "router";
  }
}

/** Classify whether a tool performs read or write operations. */
export function classifyToolAccess(toolName: string): AgentTraceToolAccess {
  const lower = toolName.toLowerCase();
  if (
    lower.startsWith("create_") ||
    lower.startsWith("update_") ||
    lower.startsWith("delete_") ||
    lower.startsWith("bulk_") ||
    lower.startsWith("toggle_")
  ) {
    return "write";
  }
  return "read";
}

/** Determine whether a tool call crosses outside the active agent's primary domain. */
export function isCrossDomainTool(toolName: string, primaryAgentName: string): boolean {
  if (toolName.includes("_other_")) {
    return true;
  }
  const agentDomain = classifyAgentDomain(primaryAgentName);
  const toolDomain = classifyToolDomain(toolName);
  return agentDomain !== "router" && toolDomain !== "router" && toolDomain !== agentDomain;
}

function truncateSummary(value: string, maxLength = DEFAULT_SUMMARY_MAX_LENGTH): string {
  const collapsed = redactSecrets(value).replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  if (maxLength <= 3) {
    return collapsed.slice(0, maxLength);
  }
  return `${collapsed.slice(0, maxLength - 3).trimEnd()}...`;
}

function formatArgValue(key: string, value: unknown): string {
  if (SENSITIVE_KEY_RE.test(key)) {
    return "[redacted]";
  }
  if (typeof value === "string") {
    return `"${truncateSummary(value, 48)}"`;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (key === "ids") {
      return `[${value.length} ${value.length === 1 ? "id" : "ids"}]`;
    }
    if (key === "milestones") {
      return `[${value.length} ${value.length === 1 ? "milestone" : "milestones"}]`;
    }
    const allPrimitive = value.every(
      (item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean",
    );
    if (allPrimitive) {
      const shown = value.slice(0, 3).map((item) => truncateSummary(String(item), 20));
      const extra = value.length > 3 ? `, +${value.length - 3}` : "";
      return `[${shown.join(", ")}${extra}]`;
    }
    return `[${value.length} items]`;
  }
  if (isPlainRecord(value)) {
    return `{${Object.keys(value).length} fields}`;
  }
  return truncateSummary(String(value), 32);
}

/** Build a concise, bounded summary of tool input arguments without leaking sensitive keys. */
export function summarizeToolArgs(args: unknown, maxLength = DEFAULT_SUMMARY_MAX_LENGTH): string {
  if (!isPlainRecord(args)) {
    return "{}";
  }

  const entries = Object.entries(args).filter(([, value]) => value !== undefined);
  if (entries.length === 0) {
    return "{}";
  }

  const priorityIndex = new Map<string, number>(
    PRIORITY_ARG_KEYS.map((key, index) => [key, index]),
  );
  entries.sort(([keyA], [keyB]) => {
    const rankA = priorityIndex.get(keyA) ?? Number.MAX_SAFE_INTEGER;
    const rankB = priorityIndex.get(keyB) ?? Number.MAX_SAFE_INTEGER;
    return rankA - rankB;
  });

  const formatted = entries.map(([key, value]) => `${key}=${formatArgValue(key, value)}`);
  return truncateSummary(formatted.join(", "), maxLength);
}

function summarizeParsedValue(
  value: unknown,
  maxLength: number,
): { status: "ok" | "error"; summary: string } {
  if (Array.isArray(value)) {
    const count = value.length;
    if (count === 0) {
      return { status: "ok", summary: "0 items" };
    }
    const titles = value
      .filter((item): item is Record<string, unknown> => isPlainRecord(item))
      .map((item) => (typeof item.title === "string" ? item.title : null))
      .filter((title): title is string => Boolean(title));

    const label = `${count} ${count === 1 ? "item" : "items"}`;
    if (titles.length === 0) {
      return { status: "ok", summary: label };
    }

    const preview = titles.slice(0, 2).map((title) => `"${truncateSummary(title, 36)}"`);
    const remaining = count - preview.length;
    const suffix = remaining > 0 ? `, +${remaining} more` : "";
    return {
      status: "ok",
      summary: truncateSummary(`${label} (${preview.join(", ")}${suffix})`, maxLength),
    };
  }

  if (isPlainRecord(value)) {
    if (value.error !== undefined && value.error !== null && value.error !== "") {
      const errorText = typeof value.error === "string" ? value.error : JSON.stringify(value.error);
      return { status: "error", summary: truncateSummary(errorText, maxLength) };
    }
    if (value.success === false) {
      const reason = value.message ?? value.error ?? "Tool execution failed";
      return { status: "error", summary: truncateSummary(String(reason), maxLength) };
    }

    if (typeof value.title === "string") {
      const meta: string[] = [];
      if (typeof value.status === "string") meta.push(value.status);
      if (typeof value.priority === "string") meta.push(value.priority);
      if (typeof value.category === "string") meta.push(value.category);
      if (Array.isArray(value.milestones) && value.milestones.length > 0) {
        const done = value.milestones.filter(
          (m) => isPlainRecord(m) && m.completed === true,
        ).length;
        meta.push(`${done}/${value.milestones.length} milestones`);
      }
      const titleText = `"${truncateSummary(value.title, 60)}"`;
      const full = meta.length > 0 ? `${titleText} (${meta.join(", ")})` : titleText;
      return { status: "ok", summary: truncateSummary(full, maxLength) };
    }

    if (typeof value.total === "number") {
      const parts = [`total=${value.total}`];
      if (typeof value.completionRate === "number") {
        parts.push(`completionRate=${value.completionRate}%`);
      }
      return { status: "ok", summary: truncateSummary(parts.join(", "), maxLength) };
    }

    if (Array.isArray(value.tags) && typeof value.count === "number") {
      const shown = value.tags
        .slice(0, 4)
        .map((tag) => truncateSummary(String(tag), 20))
        .join(", ");
      const extra = value.tags.length > 4 ? `, +${value.tags.length - 4}` : "";
      const summary = value.count === 0 ? "0 tags" : `${value.count} tags (${shown}${extra})`;
      return { status: "ok", summary: truncateSummary(summary, maxLength) };
    }

    return { status: "ok", summary: summarizeToolArgs(value, maxLength) };
  }

  return {
    status: "ok",
    summary: truncateSummary(
      value === undefined || value === null ? "ok" : String(value),
      maxLength,
    ),
  };
}

/**
 * Inspect a tool functionResponse payload and return its execution status and
 * a concise, bounded summary suitable for traces and observability spans.
 */
export function summarizeToolResult(
  response: unknown,
  maxLength = DEFAULT_SUMMARY_MAX_LENGTH,
): { status: "ok" | "error"; summary: string } {
  if (isPlainRecord(response)) {
    if (response.error !== undefined && response.error !== null && response.error !== "") {
      const errorText =
        typeof response.error === "string" ? response.error : JSON.stringify(response.error);
      return { status: "error", summary: truncateSummary(errorText, maxLength) };
    }
    if (response.success === false) {
      const reason = response.message ?? response.error ?? "Tool execution failed";
      return { status: "error", summary: truncateSummary(String(reason), maxLength) };
    }
  }

  const candidate = isPlainRecord(response)
    ? response.output !== undefined
      ? response.output
      : response.result !== undefined
        ? response.result
        : response
    : response;

  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (/^error:/i.test(trimmed)) {
      return { status: "error", summary: truncateSummary(trimmed, maxLength) };
    }
    try {
      const parsed = JSON.parse(trimmed);
      return summarizeParsedValue(parsed, maxLength);
    } catch {
      return { status: "ok", summary: truncateSummary(trimmed || "ok", maxLength) };
    }
  }

  return summarizeParsedValue(candidate, maxLength);
}

interface LangfuseSpanLike {
  end(body?: {
    output?: unknown;
    level?: "DEBUG" | "DEFAULT" | "WARNING" | "ERROR";
    metadata?: Record<string, unknown>;
  }): unknown;
}

export interface LangfuseTraceLike {
  span?(body: {
    name?: string;
    input?: unknown;
    metadata?: Record<string, unknown>;
  }): LangfuseSpanLike;
}

/**
 * Tracks routing decisions, per-tool execution latency, cross-domain activity,
 * and optional Langfuse child spans across a single agent invocation.
 */
export class AgentTraceTracker {
  private readonly startedAt: number;
  private readonly isFollowUp: boolean;
  private readonly langfuseTrace?: LangfuseTraceLike | null;
  private readonly tools: AgentTraceToolCall[] = [];
  private readonly activeStartedAt = new Map<string, number>();
  private readonly activeSpans = new Map<string, LangfuseSpanLike>();
  private routedAgentName: string | null = null;
  private sawRouter = false;
  private transferredFromRouter = false;
  private callSequence = 0;

  constructor(options: { isFollowUp?: boolean; langfuseTrace?: LangfuseTraceLike | null } = {}) {
    this.startedAt = performance.now();
    this.isFollowUp = Boolean(options.isFollowUp);
    this.langfuseTrace = options.langfuseTrace;
  }

  get routedAgent(): string | null {
    return this.routedAgentName;
  }

  /**
   * Process an ADK event and return true when trace state changed
   * (routing update, tool call started, or tool response completed).
   */
  processEvent(event: Event): boolean {
    let changed = false;

    if (event.author === "RouterAgent") {
      this.sawRouter = true;
    }

    const transferTarget = extractTransferTarget(event);
    if (transferTarget) {
      this.transferredFromRouter = true;
    }

    const nextRouted = resolveRoutingAgent(this.routedAgentName, event);
    if (nextRouted !== this.routedAgentName) {
      if (this.routedAgentName === "RouterAgent" && isSpecialistAgent(nextRouted)) {
        this.transferredFromRouter = true;
      }
      this.routedAgentName = nextRouted;
      changed = true;
    }

    for (const call of getFunctionCalls(event)) {
      if (!call.name) continue;
      if (call.name === "transfer_to_agent") {
        this.transferredFromRouter = true;
        continue;
      }

      const id = call.id || `tool-${++this.callSequence}`;
      const agentName =
        event.author && KNOWN_AGENTS.has(event.author)
          ? event.author
          : (this.routedAgentName ?? "RouterAgent");
      const domain = classifyToolDomain(call.name);
      const access = classifyToolAccess(call.name);
      const crossDomain = isCrossDomainTool(call.name, agentName);
      const argsSummary = summarizeToolArgs(call.args);

      this.tools.push({
        id,
        toolName: call.name,
        agentName,
        domain,
        access,
        crossDomain,
        argsSummary,
        status: "running",
        durationMs: 0,
      });

      this.activeStartedAt.set(id, performance.now());

      const span = this.langfuseTrace?.span?.({
        name: `tool:${call.name}`,
        input: argsSummary,
        metadata: {
          agentName,
          domain,
          access,
          crossDomain,
          toolCallId: id,
        },
      });
      if (span) {
        this.activeSpans.set(id, span);
      }

      changed = true;
    }

    for (const resp of getFunctionResponses(event)) {
      if (!resp.name || resp.name === "transfer_to_agent") {
        continue;
      }

      const { status, summary } = summarizeToolResult(resp.response);
      let entry = this.findMatchingCall(resp.id, resp.name);

      if (!entry) {
        const id = resp.id || `tool-${++this.callSequence}`;
        const agentName =
          event.author && KNOWN_AGENTS.has(event.author)
            ? event.author
            : (this.routedAgentName ?? "RouterAgent");
        entry = {
          id,
          toolName: resp.name,
          agentName,
          domain: classifyToolDomain(resp.name),
          access: classifyToolAccess(resp.name),
          crossDomain: isCrossDomainTool(resp.name, agentName),
          argsSummary: "{}",
          status,
          resultSummary: summary,
          durationMs: 1,
        };
        this.tools.push(entry);
      } else {
        const startedAt = this.activeStartedAt.get(entry.id);
        const durationMs =
          startedAt !== undefined ? Math.max(1, Math.round(performance.now() - startedAt)) : 1;
        this.activeStartedAt.delete(entry.id);

        entry.status = status;
        entry.resultSummary = summary;
        entry.durationMs = durationMs;

        const span = this.activeSpans.get(entry.id);
        if (span) {
          this.activeSpans.delete(entry.id);
          span.end({
            output: summary,
            level: status === "error" ? "ERROR" : "DEFAULT",
            metadata: {
              status,
              durationMs,
              crossDomain: entry.crossDomain,
            },
          });
        }
      }

      changed = true;
    }

    return changed;
  }

  snapshot(): AgentTrace {
    return {
      version: 1,
      routedAgent: this.routedAgentName ?? "RouterAgent",
      rationale: this.buildRationale(),
      ...(this.isFollowUp ? { isFollowUp: true } : {}),
      crossDomain: this.tools.some((tool) => tool.crossDomain),
      totalDurationMs: Math.max(1, Math.round(performance.now() - this.startedAt)),
      tools: this.tools.map((tool) => ({ ...tool })),
    };
  }

  finalize(): AgentTrace {
    const unfinishedReason = "Stream finished before tool response arrived";
    for (const tool of this.tools) {
      if (tool.status !== "running") continue;
      const startedAt = this.activeStartedAt.get(tool.id);
      const durationMs =
        startedAt !== undefined ? Math.max(1, Math.round(performance.now() - startedAt)) : 1;
      tool.status = "error";
      tool.resultSummary = unfinishedReason;
      tool.durationMs = durationMs;
    }

    for (const [id, span] of this.activeSpans.entries()) {
      const startedAt = this.activeStartedAt.get(id);
      const durationMs =
        startedAt !== undefined ? Math.max(1, Math.round(performance.now() - startedAt)) : 1;
      span.end({
        output: unfinishedReason,
        level: "WARNING",
        metadata: { durationMs },
      });
    }
    this.activeSpans.clear();
    this.activeStartedAt.clear();
    return this.snapshot();
  }

  abort(error: unknown): void {
    const message = redactSecrets(error instanceof Error ? error.message : String(error));
    for (const [id, span] of this.activeSpans.entries()) {
      const startedAt = this.activeStartedAt.get(id);
      const durationMs =
        startedAt !== undefined ? Math.max(1, Math.round(performance.now() - startedAt)) : 1;
      span.end({
        output: { error: message },
        level: "ERROR",
        metadata: { durationMs },
      });
    }
    this.activeSpans.clear();
    this.activeStartedAt.clear();
  }

  private findMatchingCall(id: string | undefined, toolName: string): AgentTraceToolCall | null {
    if (id) {
      const runningById = this.tools.find((t) => t.id === id && t.status === "running");
      if (runningById) return runningById;
      const anyById = this.tools.find((t) => t.id === id);
      if (anyById) return anyById;
    }

    for (const candidate of this.tools) {
      if (candidate.status === "running" && candidate.toolName === toolName) {
        return candidate;
      }
    }

    return null;
  }

  private buildRationale(): string {
    const agent = this.routedAgentName ?? "RouterAgent";
    let base: string;

    if (agent === "RouterAgent") {
      base = "Handled directly by RouterAgent";
    } else if (this.transferredFromRouter || this.sawRouter) {
      base = `Delegated to ${agent} via RouterAgent`;
    } else {
      base = `Handled by ${agent}`;
    }

    const crossDomains = Array.from(
      new Set(this.tools.filter((tool) => tool.crossDomain).map((tool) => tool.domain)),
    );

    if (crossDomains.length > 0) {
      return `${base} with cross-domain ${crossDomains.join(" & ")} collaboration`;
    }

    return base;
  }
}

/** Tools whose results should be rendered as entity cards in the UI. */
const TASK_CARD_TOOLS = new Set([
  "create_task",
  "update_task",
  "get_task_by_id",
  "list_tasks",
  "search_tasks",
  "create_other_task",
]);
const NOTE_CARD_TOOLS = new Set([
  "create_note",
  "update_note",
  "get_note_by_id",
  "list_notes",
  "search_notes",
  "create_other_note",
]);
const GOAL_CARD_TOOLS = new Set([
  "create_goal",
  "update_goal",
  "get_goal_by_id",
  "list_goals",
  "search_goals",
  "toggle_milestone",
  "create_other_goal",
]);

export function formatCards(cards: EntityCard[]): string {
  return cards.map((c) => `<${c.type}-card>${JSON.stringify(c.data)}</${c.type}-card>`).join("\n");
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolPayload(response: unknown): unknown {
  if (typeof response === "string") {
    try {
      return JSON.parse(response);
    } catch {
      return null;
    }
  }

  if (isPlainRecord(response)) {
    const candidate =
      response.output !== undefined
        ? response.output
        : response.result !== undefined
          ? response.result
          : response;

    if (typeof candidate === "string") {
      try {
        return JSON.parse(candidate);
      } catch {
        return null;
      }
    }

    return candidate;
  }

  return null;
}

function upsertCard(cards: EntityCard[], type: EntityCard["type"], item: unknown): void {
  if (!isPlainRecord(item)) return;
  const id = item.id;
  if (typeof id !== "string" || id.length === 0) return;

  const existingIndex = cards.findIndex((c) => c.type === type && c.data.id === id);
  if (existingIndex >= 0) {
    cards[existingIndex] = { type, data: item };
  } else {
    cards.push({ type, data: item });
  }
}

/**
 * Scan an ADK event for function responses from entity tools and collect
 * structured card data for the frontend to render inline.
 */
export function collectCards(event: Event, cards: EntityCard[]): void {
  if (!event.content?.parts) return;

  for (const part of event.content.parts) {
    const fr = part.functionResponse;
    if (!fr?.name) continue;

    const isTask = TASK_CARD_TOOLS.has(fr.name);
    const isNote = NOTE_CARD_TOOLS.has(fr.name);
    const isGoal = GOAL_CARD_TOOLS.has(fr.name);
    if (!isTask && !isNote && !isGoal) continue;

    const parsed = parseToolPayload(fr.response);
    if (!parsed) continue;

    const type: EntityCard["type"] = isTask ? "task" : isNote ? "note" : "goal";

    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        upsertCard(cards, type, item);
      }
    } else {
      upsertCard(cards, type, parsed);
    }
  }
}
