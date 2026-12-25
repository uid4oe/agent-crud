import { LlmAgent } from "@google/adk";
import type { GoalService, NoteService, TaskService } from "../../../../domain/index.js";
import { NOTE_AGENT_SYSTEM_PROMPT } from "../prompts/note.prompt.js";
import { createCrossDomainTools } from "../tools/cross-domain.tools.js";
import { createNoteTools } from "../tools/note.tools.js";
import { injectToolsTable, withCurrentDate } from "../tools/tool-helpers.js";

export function createNoteAgent(
  noteService: NoteService,
  model: string,
  crossDomainDeps?: {
    taskService?: TaskService;
    goalService?: GoalService;
  },
): LlmAgent {
  const tools = [
    ...createNoteTools(noteService),
    ...createCrossDomainTools({
      taskService: crossDomainDeps?.taskService,
      goalService: crossDomainDeps?.goalService,
    }),
  ];

  const baseInstruction = injectToolsTable(NOTE_AGENT_SYSTEM_PROMPT, tools);

  return new LlmAgent({
    name: "NoteAgent",
    model,
    description:
      "Handles everything related to notes, ideas, meeting notes, and references: creating, listing, searching, categorizing, tagging, editing, deleting, and statistics. Full language abilities (translate, rewrite, summarise, brainstorm). Can also create tasks/goals and search across domains for cross-referencing.",
    instruction: () => withCurrentDate(baseInstruction),
    tools,
    outputKey: "note_agent_response",
    disallowTransferToParent: true,
    disallowTransferToPeers: true,
  });
}
