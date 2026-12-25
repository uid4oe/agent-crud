// ============================================
// Error Types
// ============================================

export type ErrorCode =
  // Generic errors
  | "INTERNAL_ERROR"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  // Task errors
  | "TASK_NOT_FOUND"
  | "TASK_TITLE_REQUIRED"
  // Note errors
  | "NOTE_NOT_FOUND"
  | "NOTE_TITLE_REQUIRED"
  // Goal errors
  | "GOAL_NOT_FOUND"
  | "MILESTONE_NOT_FOUND"
  | "GOAL_TITLE_REQUIRED"
  // Conversation errors
  | "CONVERSATION_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "MESSAGE_NOT_EDITABLE"
  // AI errors
  | "AI_SERVICE_ERROR"
  | "AI_RATE_LIMITED"
  // Database errors
  | "DATABASE_ERROR"
  | "DATABASE_CONNECTION_ERROR";

export interface SerializedError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
  stack?: string;
}

// ============================================
// Pagination Types
// ============================================

export interface PaginationInput {
  limit?: number;
  offset?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

// ============================================
// AI Trace Types
// ============================================

export type AgentTraceDomain = "task" | "note" | "goal" | "router";
export type AgentTraceToolAccess = "read" | "write";
export type AgentTraceToolStatus = "running" | "ok" | "error";

export interface AgentTraceToolCall {
  id: string;
  toolName: string;
  agentName: string;
  domain: AgentTraceDomain;
  access: AgentTraceToolAccess;
  crossDomain: boolean;
  argsSummary: string;
  resultSummary?: string;
  status: AgentTraceToolStatus;
  durationMs: number;
}

export interface AgentTrace {
  version: 1;
  routedAgent: string;
  rationale: string;
  isFollowUp?: boolean;
  crossDomain: boolean;
  totalDurationMs: number;
  tools: AgentTraceToolCall[];
}

// ============================================
// AI Port Types
// ============================================

export interface StreamChunk {
  text: string;
  done: boolean;
  trace?: AgentTrace;
}

export interface HistoryMessage {
  role: string;
  content: string;
}

export interface AiAgentPort {
  chat(
    sessionId: string,
    userMessage: string,
    history?: HistoryMessage[],
    signal?: AbortSignal,
  ): Promise<string>;
  chatStream(
    sessionId: string,
    userMessage: string,
    history?: HistoryMessage[],
    signal?: AbortSignal,
  ): AsyncGenerator<StreamChunk, void, unknown>;
  generateTitle(userMessage: string, aiResponse: string): Promise<string>;
  summarizeConversation(messages: string): Promise<string>;
  evictSession?(sessionId: string): Promise<void> | void;
}
