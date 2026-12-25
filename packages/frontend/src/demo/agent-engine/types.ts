import { createUuid } from "../../lib/utils";
import type {
  AgentTraceDomain,
  AgentTraceToolAccess,
  AgentTraceToolCall,
  AgentTraceToolStatus,
  Goal,
  Note,
  Task,
} from "../../types";

export type AgentName = "TaskAgent" | "NoteAgent" | "GoalAgent" | "RouterAgent";
export type EntityDomain = "task" | "note" | "goal";

export type EntityCard =
  { type: "task"; data: Task } | { type: "note"; data: Note } | { type: "goal"; data: Goal };

export interface ConversationContext {
  lastAgent: AgentName | null;
  lastEntityType: EntityDomain | null;
  lastEntityId: string | null;
  lastEntityTitle: string | null;
}

export interface CompoundCreationMatch {
  primaryDomain: EntityDomain;
  secondaryDomain: EntityDomain;
  primaryModifier: string;
  secondaryModifier: string;
  primaryBody: string;
  secondaryBody: string;
}

export type RouteReason =
  | "standalone-negation"
  | "greeting"
  | "cross-domain-search"
  | "cross-domain-overview"
  | "compound-task-note"
  | "compound-task-goal"
  | "compound-note-task"
  | "compound-note-goal"
  | "compound-goal-task"
  | "compound-goal-note"
  | "milestone-keyword"
  | "follow-up-context"
  | "note-tags-query"
  | "note-idiom"
  | "colloquial-goal-errand"
  | "colloquial-goal-deadline"
  | "aspirational-goal"
  | "negation-task"
  | "negation-note"
  | "negation-goal"
  | "task-score"
  | "note-score"
  | "goal-score"
  | "store-entity-match"
  | "broad-search"
  | "action-default"
  | "fallback-help";

export interface RouteDecision {
  agent: AgentName;
  cleanedPrompt: string;
  isFollowUp: boolean;
  isCrossDomain: boolean;
  reason: RouteReason;
  hadNegation?: boolean;
  compound?: CompoundCreationMatch;
}

export interface AgentResponse {
  agent: AgentName;
  markdown: string;
  cards: EntityCard[];
  tools: AgentTraceToolCall[];
}

export function domainToAgent(domain: EntityDomain): Exclude<AgentName, "RouterAgent"> {
  switch (domain) {
    case "task":
      return "TaskAgent";
    case "note":
      return "NoteAgent";
    case "goal":
      return "GoalAgent";
  }
}

export function formatEntityCards(cards: EntityCard[]): string {
  return cards
    .map((card) => `<${card.type}-card>${JSON.stringify(card.data)}</${card.type}-card>`)
    .join("\n");
}

export interface CreateToolCallParams {
  toolName: string;
  agentName: AgentName;
  domain: AgentTraceDomain;
  access: AgentTraceToolAccess;
  crossDomain?: boolean;
  argsSummary: string;
  resultSummary?: string;
  status?: AgentTraceToolStatus;
  durationMs?: number;
}

export function createToolCall(params: CreateToolCallParams): AgentTraceToolCall {
  const defaultDuration = params.access === "write" ? 28 : 18;
  return {
    id: createUuid(),
    toolName: params.toolName,
    agentName: params.agentName,
    domain: params.domain,
    access: params.access,
    crossDomain: params.crossDomain ?? false,
    argsSummary: params.argsSummary,
    ...(params.resultSummary !== undefined ? { resultSummary: params.resultSummary } : {}),
    status: params.status ?? "ok",
    durationMs: params.durationMs ?? defaultDuration,
  };
}
