import { LlmAgent } from "@google/adk";
import { ROUTER_SYSTEM_PROMPT } from "../prompts/router.prompt.js";
import { withCurrentDate } from "../tools/tool-helpers.js";
import type { RootAgentDeps } from "../types.js";
import { createGoalAgent } from "./goal-agent.factory.js";
import { createNoteAgent } from "./note-agent.factory.js";
import { createTaskAgent } from "./task-agent.factory.js";

export function createRootAgent(deps: RootAgentDeps): LlmAgent {
  const taskAgent = createTaskAgent(deps.taskService, deps.model, {
    noteService: deps.noteService,
    goalService: deps.goalService,
  });
  const noteAgent = createNoteAgent(deps.noteService, deps.model, {
    taskService: deps.taskService,
    goalService: deps.goalService,
  });
  const goalAgent = createGoalAgent(deps.goalService, deps.model, {
    taskService: deps.taskService,
    noteService: deps.noteService,
  });

  return new LlmAgent({
    name: "RouterAgent",
    model: deps.routerModel ?? deps.model,
    description: "Root routing agent that delegates to specialized sub-agents.",
    instruction: () => withCurrentDate(ROUTER_SYSTEM_PROMPT),
    subAgents: [taskAgent, noteAgent, goalAgent],
  });
}
