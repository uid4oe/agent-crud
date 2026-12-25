import type { AgentTrace } from "../../types";

export const DEFAULT_DEMO_CHUNK_DELAY_MS = 55;

export interface DemoStreamChunk {
  text: string;
  done: boolean;
  conversationId: string;
  trace?: AgentTrace;
}
