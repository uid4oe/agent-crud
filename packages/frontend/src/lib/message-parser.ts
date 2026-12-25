import {
  VALID_GOAL_CATEGORIES,
  VALID_GOAL_STATUSES,
  VALID_NOTE_CATEGORIES,
  VALID_TASK_PRIORITIES,
  VALID_TASK_STATUSES,
} from "../config";
import type {
  AgentTrace,
  AgentTraceDomain,
  AgentTraceToolAccess,
  AgentTraceToolCall,
  AgentTraceToolStatus,
  Goal,
  Note,
  Task,
} from "../types";
import { isNonEmptyString, isPlainObject } from "./utils";

export type MessageSegment =
  | { type: "text"; content: string }
  | { type: "task-card"; data: Task }
  | { type: "note-card"; data: Note }
  | { type: "goal-card"; data: Goal };

export interface ParsedMessage {
  cleanText: string;
  routingAgent: string | null;
  tasks: Task[];
  notes: Note[];
  goals: Goal[];
  trace: AgentTrace | null;
}

type CardType = "task-card" | "note-card" | "goal-card";

type BlockTagKind = "routing-info" | CardType | "agent-trace";

const BLOCK_TAGS: ReadonlyArray<{
  kind: BlockTagKind;
  open: string;
  close: string;
  isJson: boolean;
}> = [
  { kind: "routing-info", open: "<routing-info>", close: "</routing-info>", isJson: false },
  { kind: "task-card", open: "<task-card>", close: "</task-card>", isJson: true },
  { kind: "note-card", open: "<note-card>", close: "</note-card>", isJson: true },
  { kind: "goal-card", open: "<goal-card>", close: "</goal-card>", isJson: true },
  { kind: "agent-trace", open: "<agent-trace>", close: "</agent-trace>", isJson: true },
];

const KNOWN_OPEN_TAGS = BLOCK_TAGS.map((tag) => tag.open);

const VALID_TRACE_DOMAINS = new Set<AgentTraceDomain>(["task", "note", "goal", "router"]);
const VALID_TRACE_ACCESS = new Set<AgentTraceToolAccess>(["read", "write"]);
const VALID_TRACE_STATUS = new Set<AgentTraceToolStatus>(["running", "ok", "error"]);

/**
 * Find the index right after the balanced JSON object starting at `startIdx`,
 * respecting string literals and escape sequences so tag-like text inside JSON
 * strings never prematurely closes a tag.
 */
function findBalancedJsonEnd(content: string, startIdx: number): number {
  let i = startIdx;
  while (i < content.length && /\s/.test(content[i])) {
    i++;
  }
  if (i >= content.length || (content[i] !== "{" && content[i] !== "[")) {
    return -1;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (; i < content.length; i++) {
    const ch = content[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }

  return -1;
}

/**
 * Fallback scanner for malformed/unbalanced JSON payloads that still refuses to
 * match closing tag literals appearing inside JSON string values (preventing
 * mid-stream raw JSON leakage when a string contains `</task-card>` or `</agent-trace>`).
 */
function findCloseTagOutsideJsonStrings(
  content: string,
  jsonStart: number,
  closeTag: string,
): { payloadEnd: number; afterClose: number } | null {
  let i = jsonStart;
  while (i < content.length && /\s/.test(content[i])) {
    i++;
  }
  if (i >= content.length || (content[i] !== "{" && content[i] !== "[")) {
    const fallbackClose = content.indexOf(closeTag, jsonStart);
    if (fallbackClose !== -1) {
      return {
        payloadEnd: fallbackClose,
        afterClose: fallbackClose + closeTag.length,
      };
    }
    return null;
  }

  let inString = false;
  let escaped = false;

  for (; i < content.length; i++) {
    const ch = content[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (content.startsWith(closeTag, i)) {
      return {
        payloadEnd: i,
        afterClose: i + closeTag.length,
      };
    }
  }

  return null;
}

/**
 * Locate the matching closing tag after a JSON payload, accounting for
 * embedded closing-tag text inside JSON strings.
 */
function findJsonBlockClose(
  content: string,
  jsonStart: number,
  closeTag: string,
): { payloadEnd: number; afterClose: number } | null {
  const balancedEnd = findBalancedJsonEnd(content, jsonStart);
  if (balancedEnd !== -1) {
    let wsEnd = balancedEnd;
    while (wsEnd < content.length && /\s/.test(content[wsEnd])) {
      wsEnd++;
    }
    if (content.startsWith(closeTag, wsEnd)) {
      return {
        payloadEnd: balancedEnd,
        afterClose: wsEnd + closeTag.length,
      };
    }
  }

  return findCloseTagOutsideJsonStrings(content, jsonStart, closeTag);
}

interface ScannedTag {
  kind: BlockTagKind;
  openStart: number;
  payloadStart: number;
  payloadEnd: number;
  afterClose: number;
  closed: boolean;
}

function findEarliestBlockTag(content: string, cursor: number): ScannedTag | null {
  let earliest: { tag: (typeof BLOCK_TAGS)[number]; openStart: number } | null = null;

  for (const tag of BLOCK_TAGS) {
    const idx = content.indexOf(tag.open, cursor);
    if (idx !== -1 && (earliest === null || idx < earliest.openStart)) {
      earliest = { tag, openStart: idx };
    }
  }

  if (!earliest) return null;

  const { tag, openStart } = earliest;
  const payloadStart = openStart + tag.open.length;

  if (tag.isJson) {
    const match = findJsonBlockClose(content, payloadStart, tag.close);
    if (!match) {
      return {
        kind: tag.kind,
        openStart,
        payloadStart,
        payloadEnd: content.length,
        afterClose: content.length,
        closed: false,
      };
    }
    return {
      kind: tag.kind,
      openStart,
      payloadStart,
      payloadEnd: match.payloadEnd,
      afterClose: match.afterClose,
      closed: true,
    };
  }

  const closeIdx = content.indexOf(tag.close, payloadStart);
  if (closeIdx === -1) {
    return {
      kind: tag.kind,
      openStart,
      payloadStart,
      payloadEnd: content.length,
      afterClose: content.length,
      closed: false,
    };
  }

  return {
    kind: tag.kind,
    openStart,
    payloadStart,
    payloadEnd: closeIdx,
    afterClose: closeIdx + tag.close.length,
    closed: true,
  };
}

function isValidTaskCard(value: unknown): value is Task {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.title)) return false;
  if (typeof value.status !== "string" || !VALID_TASK_STATUSES.has(value.status)) {
    return false;
  }
  if (
    value.priority !== undefined &&
    (typeof value.priority !== "string" || !VALID_TASK_PRIORITIES.has(value.priority))
  ) {
    return false;
  }
  if (
    value.tags !== undefined &&
    (!Array.isArray(value.tags) || !value.tags.every((t) => typeof t === "string"))
  ) {
    return false;
  }
  return true;
}

function isValidNoteCard(value: unknown): value is Note {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.title)) return false;
  if (typeof value.category !== "string" || !VALID_NOTE_CATEGORIES.has(value.category)) {
    return false;
  }
  if (value.content !== undefined && typeof value.content !== "string") return false;
  if (
    value.tags !== undefined &&
    (!Array.isArray(value.tags) || !value.tags.every((t) => typeof t === "string"))
  ) {
    return false;
  }
  return true;
}

function isValidGoalCard(value: unknown): value is Goal {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.title)) return false;
  if (typeof value.status !== "string" || !VALID_GOAL_STATUSES.has(value.status)) {
    return false;
  }
  if (typeof value.category !== "string" || !VALID_GOAL_CATEGORIES.has(value.category)) {
    return false;
  }
  if (
    value.milestones !== undefined &&
    (!Array.isArray(value.milestones) ||
      !value.milestones.every(
        (m) =>
          isPlainObject(m) &&
          typeof m.completed === "boolean" &&
          (m.title === undefined || typeof m.title === "string"),
      ))
  ) {
    return false;
  }
  return true;
}

function isValidAgentTraceToolCall(value: unknown): value is AgentTraceToolCall {
  if (!isPlainObject(value)) return false;
  if (!isNonEmptyString(value.id)) return false;
  if (!isNonEmptyString(value.toolName)) return false;
  if (!isNonEmptyString(value.agentName)) return false;
  if (
    typeof value.domain !== "string" ||
    !VALID_TRACE_DOMAINS.has(value.domain as AgentTraceDomain)
  ) {
    return false;
  }
  if (
    typeof value.access !== "string" ||
    !VALID_TRACE_ACCESS.has(value.access as AgentTraceToolAccess)
  ) {
    return false;
  }
  if (typeof value.crossDomain !== "boolean") return false;
  if (typeof value.argsSummary !== "string") return false;
  if (value.resultSummary !== undefined && typeof value.resultSummary !== "string") return false;
  if (
    typeof value.status !== "string" ||
    !VALID_TRACE_STATUS.has(value.status as AgentTraceToolStatus)
  ) {
    return false;
  }
  if (
    typeof value.durationMs !== "number" ||
    !Number.isFinite(value.durationMs) ||
    value.durationMs < 0
  ) {
    return false;
  }
  return true;
}

function isValidAgentTrace(value: unknown): value is AgentTrace {
  if (!isPlainObject(value)) return false;
  if (value.version !== 1) return false;
  if (!isNonEmptyString(value.routedAgent)) return false;
  if (!isNonEmptyString(value.rationale)) return false;
  if (value.isFollowUp !== undefined && typeof value.isFollowUp !== "boolean") return false;
  if (typeof value.crossDomain !== "boolean") return false;
  if (
    typeof value.totalDurationMs !== "number" ||
    !Number.isFinite(value.totalDurationMs) ||
    value.totalDurationMs < 0
  ) {
    return false;
  }
  if (!Array.isArray(value.tools)) return false;
  return value.tools.every(isValidAgentTraceToolCall);
}

function stripTrailingPartialOpenTag(text: string): string {
  const lastLt = text.lastIndexOf("<");
  if (lastLt !== -1) {
    const trailing = text.slice(lastLt);
    if (
      trailing.length > 0 &&
      KNOWN_OPEN_TAGS.some((tag) => tag.startsWith(trailing) && trailing.length < tag.length)
    ) {
      return text.slice(0, lastLt);
    }
  }
  return text;
}

interface ScanBlockTagsHandlers {
  onText?: (text: string, isTrailing: boolean) => void;
  onTag?: (tag: ScannedTag, payload: string) => boolean | void;
}

function scanBlockTags(content: string, handlers: ScanBlockTagsHandlers): void {
  let cursor = 0;

  while (cursor < content.length) {
    const tag = findEarliestBlockTag(content, cursor);

    if (!tag) {
      handlers.onText?.(content.slice(cursor), true);
      break;
    }

    if (tag.openStart > cursor) {
      handlers.onText?.(content.slice(cursor, tag.openStart), false);
    }

    if (!tag.closed) {
      break;
    }

    const payload = content.slice(tag.payloadStart, tag.payloadEnd).trim();
    if (handlers.onTag?.(tag, payload) === false) {
      break;
    }

    cursor = tag.afterClose;
  }
}

function parseCardPayload(
  kind: CardType,
  payload: string,
): Exclude<MessageSegment, { type: "text" }> | null {
  try {
    const data: unknown = JSON.parse(payload);
    if (kind === "task-card" && isValidTaskCard(data)) {
      return { type: "task-card", data };
    }
    if (kind === "note-card" && isValidNoteCard(data)) {
      return { type: "note-card", data };
    }
    if (kind === "goal-card" && isValidGoalCard(data)) {
      return { type: "goal-card", data };
    }
  } catch {
    // Malformed JSON — skip cleanly
  }
  return null;
}

function parseTracePayload(payload: string): AgentTrace | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (isValidAgentTrace(parsed)) {
      return parsed;
    }
  } catch {
    // Malformed JSON degrades gracefully to null
  }
  return null;
}

/**
 * Parse text and validated entity card segments from message content while skipping
 * metadata blocks (`<routing-info>`, `<agent-trace>`).
 */
export function parseMessageContent(content: string): MessageSegment[] {
  const segments: MessageSegment[] = [];

  scanBlockTags(content, {
    onText: (raw, isTrailing) => {
      const text = (isTrailing ? stripTrailingPartialOpenTag(raw) : raw).trim();
      if (text) segments.push({ type: "text", content: text });
    },
    onTag: (tag, payload) => {
      if (tag.kind === "task-card" || tag.kind === "note-card" || tag.kind === "goal-card") {
        const card = parseCardPayload(tag.kind, payload);
        if (card) segments.push(card);
      }
    },
  });

  return segments;
}

/** Extract routing agent name from message content. */
export function extractRoutingInfo(content: string): string | null {
  let agent: string | null = null;

  scanBlockTags(content, {
    onTag: (tag, payload) => {
      if (tag.kind === "routing-info") {
        agent = payload || null;
        return false;
      }
    },
  });

  return agent;
}

/** Extract and strictly validate the embedded `<agent-trace>` payload from message content. */
export function extractAgentTrace(content: string): AgentTrace | null {
  let lastValid: AgentTrace | null = null;

  scanBlockTags(content, {
    onTag: (tag, payload) => {
      if (tag.kind === "agent-trace") {
        const parsed = parseTracePayload(payload);
        if (parsed) lastValid = parsed;
      }
    },
  });

  return lastValid;
}

/**
 * Strip complete and in-progress streaming card, routing, and trace tags from content,
 * preventing any raw XML or JSON flashes while tokens stream.
 */
export function stripCardTags(content: string): string {
  const chunks: string[] = [];

  scanBlockTags(content, {
    onText: (raw) => {
      chunks.push(raw);
    },
  });

  return stripTrailingPartialOpenTag(chunks.join("")).trim();
}

/** Parse clean prose, routing info, validated entity cards, and structured agent trace in one pass. */
export function parseMessage(content: string): ParsedMessage {
  const textChunks: string[] = [];
  let routingAgent: string | null = null;
  const tasks: Task[] = [];
  const notes: Note[] = [];
  const goals: Goal[] = [];
  let trace: AgentTrace | null = null;

  scanBlockTags(content, {
    onText: (raw) => {
      textChunks.push(raw);
    },
    onTag: (tag, payload) => {
      if (tag.kind === "routing-info") {
        if (routingAgent === null && payload) {
          routingAgent = payload;
        }
      } else if (tag.kind === "agent-trace") {
        const parsed = parseTracePayload(payload);
        if (parsed) trace = parsed;
      } else {
        const card = parseCardPayload(tag.kind, payload);
        if (card?.type === "task-card") tasks.push(card.data);
        else if (card?.type === "note-card") notes.push(card.data);
        else if (card?.type === "goal-card") goals.push(card.data);
      }
    },
  });

  return {
    cleanText: stripTrailingPartialOpenTag(textChunks.join("")).trim(),
    routingAgent,
    tasks,
    notes,
    goals,
    trace,
  };
}
