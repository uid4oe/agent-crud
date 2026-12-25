import type { InMemoryRunner } from "@google/adk";
import type { GoogleGenAI } from "@google/genai";
import type { Langfuse } from "langfuse";
import type { GoalService, NoteService, TaskService } from "../../../domain/index.js";
import type { Config } from "../../config/types.js";

export interface RootAgentDeps {
  taskService: TaskService;
  noteService: NoteService;
  goalService: GoalService;
  model: string;
  routerModel?: string;
}

export interface AdkAgentAdapterConfig {
  taskService: TaskService;
  noteService: NoteService;
  goalService: GoalService;
  model: string;
  routerModel?: string;
  apiKey: string;
  langfuseConfig?: Config["langfuse"];
  runner?: Pick<InMemoryRunner, "runAsync" | "sessionService">;
  genai?: Pick<GoogleGenAI, "models">;
  langfuse?: Langfuse | null;
  idleTimeoutMs?: number;
  totalTimeoutMs?: number;
  maxSessions?: number;
  sessionTtlMs?: number;
}

export interface EntityCard {
  type: "task" | "note" | "goal";
  data: Record<string, unknown>;
}
