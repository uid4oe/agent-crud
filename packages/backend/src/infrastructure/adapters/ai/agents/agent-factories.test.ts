import type { FunctionTool, LlmAgent, ReadonlyContext } from "@google/adk";
import { describe, expect, it } from "vitest";
import type { GoalService, NoteService, TaskService } from "../../../../domain/index.js";
import { createGoalAgent } from "./goal-agent.factory.js";
import { createNoteAgent } from "./note-agent.factory.js";
import { createRootAgent } from "./root-agent.factory.js";
import { createTaskAgent } from "./task-agent.factory.js";

function makeStubServices() {
  return {
    taskService: {} as TaskService,
    noteService: {} as NoteService,
    goalService: {} as GoalService,
  };
}

async function resolveInstruction(agent: LlmAgent): Promise<string> {
  const instr = agent.instruction;
  if (typeof instr === "function") {
    return await instr({} as ReadonlyContext);
  }
  return instr ?? "";
}

describe("AI Agent Factories", () => {
  it("wires RouterAgent with TaskAgent, NoteAgent, and GoalAgent sub-agents", () => {
    const root = createRootAgent({
      ...makeStubServices(),
      model: "gemini-2.5-pro",
      routerModel: "gemini-2.5-flash",
    });

    expect(root.name).toBe("RouterAgent");
    expect(root.model).toBe("gemini-2.5-flash");
    expect(root.tools).toHaveLength(0);
    expect(root.subAgents).toHaveLength(3);
    expect(root.subAgents.map((a) => a.name)).toEqual(["TaskAgent", "NoteAgent", "GoalAgent"]);

    for (const sub of root.subAgents as LlmAgent[]) {
      expect(sub.model).toBe("gemini-2.5-pro");
    }
  });

  it("falls back to main model for RouterAgent when routerModel is omitted", () => {
    const root = createRootAgent({
      ...makeStubServices(),
      model: "gemini-2.5-flash",
    });

    expect(root.model).toBe("gemini-2.5-flash");
  });

  it("configures all three specialist agents with disallowTransferToParent/Peers and 12 tools each", () => {
    const root = createRootAgent({
      ...makeStubServices(),
      model: "gemini-2.5-flash",
    });

    const [taskAgent, noteAgent, goalAgent] = root.subAgents as LlmAgent[];

    for (const agent of [taskAgent, noteAgent, goalAgent]) {
      expect(agent.disallowTransferToParent).toBe(true);
      expect(agent.disallowTransferToPeers).toBe(true);
      expect(agent.tools).toHaveLength(12);
    }

    expect(taskAgent.outputKey).toBe("task_agent_response");
    expect(noteAgent.outputKey).toBe("note_agent_response");
    expect(goalAgent.outputKey).toBe("goal_agent_response");
  });

  it("gives each specialist only its 8 primary tools when cross-domain services are omitted", () => {
    const { taskService, noteService, goalService } = makeStubServices();

    expect(createTaskAgent(taskService, "gemini-2.5-flash").tools).toHaveLength(8);
    expect(createNoteAgent(noteService, "gemini-2.5-flash").tools).toHaveLength(8);
    expect(createGoalAgent(goalService, "gemini-2.5-flash").tools).toHaveLength(8);
  });

  it("injects complete tools table with zero leftover {{TOOLS_TABLE}} placeholders", async () => {
    const root = createRootAgent({
      ...makeStubServices(),
      model: "gemini-2.5-flash",
    });

    const rootInstruction = await resolveInstruction(root);
    expect(rootInstruction).toContain("Today's date:");
    expect(rootInstruction).not.toContain("{{TOOLS_TABLE}}");

    for (const specialist of root.subAgents as LlmAgent[]) {
      const instruction = await resolveInstruction(specialist);
      expect(instruction).toContain("Today's date:");
      expect(instruction).not.toContain("{{TOOLS_TABLE}}");

      for (const tool of specialist.tools as FunctionTool[]) {
        expect(instruction).toContain(`| ${tool.name} |`);
      }
    }
  });

  it("produces valid ADK function declarations for every specialist tool", () => {
    const root = createRootAgent({
      ...makeStubServices(),
      model: "gemini-2.5-flash",
    });

    for (const specialist of root.subAgents as LlmAgent[]) {
      for (const tool of specialist.tools as FunctionTool[]) {
        const declaration = tool._getDeclaration();
        expect(declaration.name).toBe(tool.name);
        expect(declaration.description).toBeTruthy();
        expect(declaration.parameters).toBeDefined();
      }
    }
  });
});
