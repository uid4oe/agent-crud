import { LlmAgent } from "@google/adk";
import type { GoalService, NoteService, TaskService } from "../../../../domain/index.js";
import { TASK_AGENT_SYSTEM_PROMPT } from "../prompts/task.prompt.js";
import { createCrossDomainTools } from "../tools/cross-domain.tools.js";
import { createTaskTools } from "../tools/task.tools.js";
import { injectToolsTable, withCurrentDate } from "../tools/tool-helpers.js";

export function createTaskAgent(
  taskService: TaskService,
  model: string,
  crossDomainDeps?: {
    noteService?: NoteService;
    goalService?: GoalService;
  },
): LlmAgent {
  const tools = [
    ...createTaskTools(taskService),
    ...createCrossDomainTools({
      noteService: crossDomainDeps?.noteService,
      goalService: crossDomainDeps?.goalService,
    }),
  ];

  const baseInstruction = injectToolsTable(TASK_AGENT_SYSTEM_PROMPT, tools);

  return new LlmAgent({
    name: "TaskAgent",
    model,
    description:
      "Handles everything related to tasks, todos, and reminders: creating, listing, searching, updating status, editing, deleting, bulk updates, and statistics. Full language abilities (translate, rewrite, summarise, analyse). Can also create notes/goals and search across domains for cross-referencing.",
    instruction: () => withCurrentDate(baseInstruction),
    tools,
    outputKey: "task_agent_response",
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
  });
}
