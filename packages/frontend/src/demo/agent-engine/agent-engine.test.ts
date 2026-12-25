import { describe, expect, it } from "vitest";
import { PRIMARY_SUGGESTIONS, QUICK_ACTIONS } from "../../components/chat/welcome-screen.data";
import { AUTO_DEMO_CONVERSATION_TITLE, DEMO_STEPS } from "../../config/demo-prompts";
import {
  extractAgentTrace,
  extractRoutingInfo,
  parseMessageContent,
} from "../../lib/message-parser";
import { createDemoStore } from "../demo-store";
import { extractConversationContext, routePrompt } from "./router";
import { executeAgentTurn } from "./streamer";

const README_30_TOOLS = new Set([
  // Tasks (8)
  "list_tasks",
  "get_task_by_id",
  "search_tasks",
  "get_task_statistics",
  "create_task",
  "update_task",
  "delete_task",
  "bulk_update_tasks",
  // Notes (8)
  "list_notes",
  "get_note_by_id",
  "search_notes",
  "get_note_statistics",
  "create_note",
  "update_note",
  "delete_note",
  "get_all_tags",
  // Goals (8)
  "list_goals",
  "get_goal_by_id",
  "search_goals",
  "get_goal_statistics",
  "create_goal",
  "update_goal",
  "delete_goal",
  "toggle_milestone",
  // Cross-domain helpers (6)
  "search_other_tasks",
  "create_other_task",
  "search_other_notes",
  "create_other_note",
  "search_other_goals",
  "create_other_goal",
]);

function assertValidTurnTrace(fullContent: string, expectedAgent: string) {
  const trace = extractAgentTrace(fullContent);
  expect(trace).not.toBeNull();
  expect(trace!.version).toBe(1);
  expect(trace!.routedAgent).toBe(expectedAgent);
  // Rationale must be human-readable prose, never a raw kebab-case slug
  expect(trace!.rationale).not.toMatch(/^[a-z]+(?:-[a-z]+)+$/);
  expect(trace!.rationale.length).toBeGreaterThan(10);
  expect(trace!.totalDurationMs).toBeGreaterThan(0);
  for (const tool of trace!.tools) {
    expect(README_30_TOOLS.has(tool.toolName)).toBe(true);
    expect(tool.status).toBe("ok");
    expect(tool.durationMs).toBeGreaterThan(0);
  }
  return trace!;
}

describe("demo agent-engine", () => {
  // Wednesday, April 15, 2026
  const fixedNow = new Date(2026, 3, 15, 10, 0, 0);

  describe("README routing table examples (all 7 verbatim)", () => {
    it("routes and executes every README routing example with accurate tools and rationale", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      // 1. "Add a task to buy milk" -> TaskAgent
      const t1 = executeAgentTurn(store, conv.id, "Add a task to buy milk", fixedNow);
      expect(t1.response.agent).toBe("TaskAgent");
      const trace1 = assertValidTurnTrace(t1.fullContent, "TaskAgent");
      expect(trace1.tools.map((t) => t.toolName)).toEqual(["create_task"]);
      const milkTask = store.searchTasks("buy milk")[0];
      expect(milkTask).toBeDefined();

      // 5. "Mark it high priority" -> previous agent (TaskAgent) follow-up
      const t5 = executeAgentTurn(store, conv.id, "Mark it high priority", fixedNow);
      expect(t5.response.agent).toBe("TaskAgent");
      const trace5 = assertValidTurnTrace(t5.fullContent, "TaskAgent");
      expect(trace5.isFollowUp).toBe(true);
      expect(trace5.tools.map((t) => t.toolName)).toEqual(["update_task"]);
      expect(store.getTaskById(milkTask.id)?.priority).toBe("high");

      // 2. "Note to self: buy milk" -> NoteAgent
      const t2 = executeAgentTurn(store, conv.id, "Note to self: buy milk", fixedNow);
      expect(t2.response.agent).toBe("NoteAgent");
      const trace2 = assertValidTurnTrace(t2.fullContent, "NoteAgent");
      expect(trace2.tools.map((t) => t.toolName)).toEqual(["create_note"]);
      expect(trace2.rationale.toLowerCase()).toContain("idiom");

      // 3. "My goal is to finish the report by Friday" -> TaskAgent (colloquial deadline)
      const t3 = executeAgentTurn(
        store,
        conv.id,
        "My goal is to finish the report by Friday",
        fixedNow,
      );
      expect(t3.response.agent).toBe("TaskAgent");
      const trace3 = assertValidTurnTrace(t3.fullContent, "TaskAgent");
      expect(trace3.tools.map((t) => t.toolName)).toEqual(["create_task"]);
      expect(trace3.rationale.toLowerCase()).toContain("colloquial");
      const reportTask = store.searchTasks("Finish the report")[0];
      expect(reportTask).toBeDefined();
      expect(reportTask.dueDate).toBe("2026-04-17T00:00:00.000Z");

      // 4. "I want to run a half marathon this year" -> GoalAgent with smart milestones
      const t4 = executeAgentTurn(
        store,
        conv.id,
        "I want to run a half marathon this year",
        fixedNow,
      );
      expect(t4.response.agent).toBe("GoalAgent");
      const trace4 = assertValidTurnTrace(t4.fullContent, "GoalAgent");
      expect(trace4.tools.map((t) => t.toolName)).toEqual(["create_goal"]);
      expect(t4.response.cards[0]?.type).toBe("goal");
      if (t4.response.cards[0]?.type === "goal") {
        expect(t4.response.cards[0].data.milestones.length).toBeGreaterThanOrEqual(3);
      }

      // 6. "Create a task AND a note about the Sweden trip" -> TaskAgent + create_other_note
      const t6 = executeAgentTurn(
        store,
        conv.id,
        "Create a task AND a note about the Sweden trip",
        fixedNow,
      );
      expect(t6.response.agent).toBe("TaskAgent");
      const trace6 = assertValidTurnTrace(t6.fullContent, "TaskAgent");
      expect(trace6.crossDomain).toBe(true);
      expect(trace6.tools.map((t) => t.toolName)).toEqual(["create_task", "create_other_note"]);
      expect(trace6.tools[1].crossDomain).toBe(true);
      expect(t6.response.cards.some((c) => c.type === "task")).toBe(true);
      expect(t6.response.cards.some((c) => c.type === "note")).toBe(true);

      // 7. "Don't create a task, just make a note" -> NoteAgent
      const t7 = executeAgentTurn(
        store,
        conv.id,
        "Don't create a task, just make a note",
        fixedNow,
      );
      expect(t7.response.agent).toBe("NoteAgent");
      const trace7 = assertValidTurnTrace(t7.fullContent, "NoteAgent");
      expect(trace7.tools.map((t) => t.toolName)).toEqual(["create_note"]);
      expect(trace7.rationale.toLowerCase()).toContain("negation");
    });
  });

  describe("intent routing & disambiguation", () => {
    it("routes colloquial goals, aspirations, idioms, negations, greetings, and cross-domain queries", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      expect(routePrompt("Hello!", [], store).agent).toBe("RouterAgent");
      expect(routePrompt("note to self: renew passport before June", [], store).agent).toBe(
        "NoteAgent",
      );
      expect(routePrompt("Jot down pick up dry cleaning", [], store).agent).toBe("NoteAgent");
      expect(
        routePrompt("Remember that staging tokens rotate every 30 days", [], store).agent,
      ).toBe("NoteAgent");

      // Colloquial deadline & errand goals -> TaskAgent
      expect(routePrompt("my goal is to buy milk and eggs", [], store).agent).toBe("TaskAgent");
      expect(routePrompt("My goal is to review the PR today", [], store).agent).toBe("TaskAgent");
      expect(routePrompt("My goal is to write tests before Monday", [], store).agent).toBe(
        "TaskAgent",
      );

      // Long-term aspirations -> GoalAgent with smart milestones
      expect(routePrompt("my goal is to run a marathon this year", [], store).agent).toBe(
        "GoalAgent",
      );
      const spanishGoal = executeAgentTurn(
        store,
        conv.id,
        "I want to learn Spanish this year",
        fixedNow,
      );
      expect(spanishGoal.response.agent).toBe("GoalAgent");
      expect(spanishGoal.response.cards[0]?.type).toBe("goal");
      if (spanishGoal.response.cards[0]?.type === "goal") {
        expect(spanishGoal.response.cards[0].data.title).toBe("Learn Spanish");
        expect(spanishGoal.response.cards[0].data.milestones.length).toBeGreaterThanOrEqual(3);
      }

      const meditateGoal = executeAgentTurn(
        store,
        conv.id,
        "I'd like to meditate every morning",
        fixedNow,
      );
      expect(meditateGoal.response.agent).toBe("GoalAgent");
      if (meditateGoal.response.cards[0]?.type === "goal") {
        expect(meditateGoal.response.cards[0].data.category).toBe("mindfulness");
        expect(meditateGoal.response.cards[0].data.milestones.length).toBeGreaterThanOrEqual(3);
      }

      // Negation variants across all domains
      expect(
        routePrompt("don't create a task, just make a note about GraphQL caching", [], store).agent,
      ).toBe("NoteAgent");
      expect(
        routePrompt("Don't create a task — make a note about Redis caching", [], store).agent,
      ).toBe("NoteAgent");
      expect(routePrompt("No task, just a note: buy milk", [], store).agent).toBe("NoteAgent");
      expect(
        routePrompt("Instead of a task, make a note about API pagination", [], store).agent,
      ).toBe("NoteAgent");
      expect(
        routePrompt("Make a note rather than a task about API pagination", [], store).agent,
      ).toBe("NoteAgent");
      expect(routePrompt("Don't make a note — create a task to file taxes", [], store).agent).toBe(
        "TaskAgent",
      );
      expect(
        routePrompt("Instead of a note, create a goal to read 12 books", [], store).agent,
      ).toBe("GoalAgent");
      expect(
        routePrompt("Create a task rather than a goal to update billing info", [], store).agent,
      ).toBe("TaskAgent");

      // Cross-domain overview vs compound specialist creation
      expect(routePrompt("Plan my week across tasks, notes, and goals", [], store).agent).toBe(
        "RouterAgent",
      );
      expect(
        routePrompt(
          'Create a task called "Ship docs" and a note titled "Docs checklist"',
          [],
          store,
        ).agent,
      ).toBe("TaskAgent");

      // Preserves 'about' in legitimate task titles
      const docsTurn = executeAgentTurn(
        store,
        conv.id,
        "Create a task to write docs about auth",
        fixedNow,
      );
      expect(docsTurn.response.agent).toBe("TaskAgent");
      expect(docsTurn.response.cards[0]?.data.title).toBe("Write docs about auth");
    });

    it("handles rich conversational follow-ups: priority, rename, tag, reschedule, status, append, milestones, and post-compound", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const turn1 = executeAgentTurn(
        store,
        conv.id,
        'Create a task called "Audit bundle size"',
        fixedNow,
      );
      const createdId = turn1.response.cards[0].data.id;

      executeAgentTurn(store, conv.id, "make it high priority", fixedNow);
      expect(store.getTaskById(createdId)?.priority).toBe("high");

      executeAgentTurn(store, conv.id, 'rename it to "Audit frontend bundle"', fixedNow);
      expect(store.getTaskById(createdId)?.title).toBe("Audit frontend bundle");

      executeAgentTurn(store, conv.id, "tag it performance", fixedNow);
      expect(store.getTaskById(createdId)?.tags).toContain("performance");

      executeAgentTurn(store, conv.id, "reschedule it to Friday", fixedNow);
      expect(store.getTaskById(createdId)?.dueDate).toBe("2026-04-17T00:00:00.000Z");

      executeAgentTurn(store, conv.id, "mark it done", fixedNow);
      expect(store.getTaskById(createdId)?.status).toBe("completed");

      executeAgentTurn(store, conv.id, "reopen it", fixedNow);
      expect(store.getTaskById(createdId)?.status).toBe("pending");

      executeAgentTurn(store, conv.id, "delete that", fixedNow);
      expect(store.getTaskById(createdId)).toBeNull();

      // Note follow-ups: append, tag, rename
      const noteTurn = executeAgentTurn(store, conv.id, "Jot down pack rain jacket", fixedNow);
      expect(noteTurn.response.agent).toBe("NoteAgent");
      const noteId = noteTurn.response.cards[0].data.id;

      executeAgentTurn(store, conv.id, 'append "extra socks" to it', fixedNow);
      expect(store.getNoteById(noteId)?.content).toContain("extra socks");

      executeAgentTurn(store, conv.id, "tag it travel", fixedNow);
      expect(store.getNoteById(noteId)?.tags).toContain("travel");

      // Goal follow-ups: ordinal milestone, add milestone, abandon
      const goalTurn = executeAgentTurn(
        store,
        conv.id,
        'Create a goal called "Learn Piano" with milestones: buy keyboard, learn scales, play first song',
        fixedNow,
      );
      const goalId = goalTurn.response.cards[0].data.id;

      executeAgentTurn(store, conv.id, "mark the first milestone complete", fixedNow);
      expect(store.getGoalById(goalId)?.milestones[0].completed).toBe(true);

      const toggleBack = executeAgentTurn(store, conv.id, "toggle the first milestone", fixedNow);
      expect(store.getGoalById(goalId)?.milestones[0].completed).toBe(false);
      expect(toggleBack.response.markdown).toContain("incomplete");

      executeAgentTurn(store, conv.id, 'add milestone "Perform recital" to it', fixedNow);
      expect(store.getGoalById(goalId)?.milestones).toHaveLength(4);

      const goalCountBeforeSet = store.listGoals({ limit: 100 }).total;
      const setCompleted = executeAgentTurn(store, conv.id, "set it to completed", fixedNow);
      expect(setCompleted.response.agent).toBe("GoalAgent");
      expect(store.listGoals({ limit: 100 }).total).toBe(goalCountBeforeSet);
      expect(store.getGoalById(goalId)?.status).toBe("completed");

      executeAgentTurn(store, conv.id, "abandon it", fixedNow);
      expect(store.getGoalById(goalId)?.status).toBe("abandoned");

      // Creation prompts containing delete/remove verbs must create rather than delete
      const removeTask = executeAgentTurn(
        store,
        conv.id,
        "Create a task to remove unused CSS",
        fixedNow,
      );
      expect(removeTask.response.agent).toBe("TaskAgent");
      expect(removeTask.response.cards[0]?.data.title).toBe("Remove unused CSS");

      const removeNote = executeAgentTurn(
        store,
        conv.id,
        "Create a note about how to delete old volumes",
        fixedNow,
      );
      expect(removeNote.response.agent).toBe("NoteAgent");
      expect(removeNote.response.cards).toHaveLength(1);

      const removeGoal = executeAgentTurn(
        store,
        conv.id,
        "Create a goal to remove refined sugar",
        fixedNow,
      );
      expect(removeGoal.response.agent).toBe("GoalAgent");
      expect(removeGoal.response.cards[0]?.data.title).toBe("Remove refined sugar");

      // Post-compound follow-up targets primary specialist's entity
      const compoundTurn = executeAgentTurn(
        store,
        conv.id,
        "Create a task AND a note about the Norway ferry",
        fixedNow,
      );
      expect(compoundTurn.response.agent).toBe("TaskAgent");
      const ferryTaskId = compoundTurn.response.cards.find((c) => c.type === "task")!.data.id;

      const postCompoundFollowUp = executeAgentTurn(
        store,
        conv.id,
        "make it high priority",
        fixedNow,
      );
      expect(postCompoundFollowUp.response.agent).toBe("TaskAgent");
      expect(store.getTaskById(ferryTaskId)?.priority).toBe("high");
    });

    it("supports follow-up after RouterAgent single-entity response and avoids binding lastEntityId after multi-item lists", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });

      // Multi-item list query should NOT falsely bind lastEntityId
      const listConv = store.createConversation();
      executeAgentTurn(store, listConv.id, "List all my tasks", fixedNow);
      const listCtx = extractConversationContext(store.getMessages(listConv.id));
      expect(listCtx.lastAgent).toBe("TaskAgent");
      expect(listCtx.lastEntityId).toBeNull();

      // RouterAgent response referencing a single entity still enables specialist follow-up
      const routerConv = store.createConversation();
      const targetTask = store.createTask({ title: "Unique Aurora Task", priority: "low" });
      store.addMessage(routerConv.id, "user", "Find everything related to Aurora");
      store.addMessage(
        routerConv.id,
        "model",
        `<routing-info>RouterAgent</routing-info>\nFound 1 item.\n<task-card>${JSON.stringify(targetTask)}</task-card>`,
      );

      const followUp = executeAgentTurn(store, routerConv.id, "make it high priority", fixedNow);
      expect(followUp.response.agent).toBe("TaskAgent");
      expect(store.getTaskById(targetTask.id)?.priority).toBe("high");
    });

    it("handles all 6 compound multi-domain pairs with primary specialist attribution and create_other_* tools", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const cases: Array<{
        prompt: string;
        expectedAgent: string;
        expectedTools: [string, string];
        cardTypes: [string, string];
      }> = [
        {
          prompt: 'Create a task called "Pack adapter" and create a note titled "Packing reminder"',
          expectedAgent: "TaskAgent",
          expectedTools: ["create_task", "create_other_note"],
          cardTypes: ["task", "note"],
        },
        {
          prompt:
            'Save a note titled "Tokyo itinerary" and add a task called "Reserve Shinkansen pass"',
          expectedAgent: "NoteAgent",
          expectedTools: ["create_note", "create_other_task"],
          cardTypes: ["note", "task"],
        },
        {
          prompt: "Create a task to buy running shoes and a fitness goal to run 10K",
          expectedAgent: "TaskAgent",
          expectedTools: ["create_task", "create_other_goal"],
          cardTypes: ["task", "goal"],
        },
        {
          prompt: "Create a fitness goal to run 10K and a task to buy trail shoes",
          expectedAgent: "GoalAgent",
          expectedTools: ["create_goal", "create_other_task"],
          cardTypes: ["goal", "task"],
        },
        {
          prompt: 'Save a note titled "Spanish study tips" and a goal called "Reach B1 Spanish"',
          expectedAgent: "NoteAgent",
          expectedTools: ["create_note", "create_other_goal"],
          cardTypes: ["note", "goal"],
        },
        {
          prompt: 'Create a goal called "Read 12 books" and a note titled "Reading list notes"',
          expectedAgent: "GoalAgent",
          expectedTools: ["create_goal", "create_other_note"],
          cardTypes: ["goal", "note"],
        },
      ];

      for (const testCase of cases) {
        const res = executeAgentTurn(store, conv.id, testCase.prompt, fixedNow);
        expect(res.response.agent).toBe(testCase.expectedAgent);
        const trace = assertValidTurnTrace(res.fullContent, testCase.expectedAgent);
        expect(trace.crossDomain).toBe(true);
        expect(trace.tools.map((t) => t.toolName)).toEqual(testCase.expectedTools);
        expect(trace.tools[0].crossDomain).toBe(false);
        expect(trace.tools[1].crossDomain).toBe(true);
        expect(res.response.cards.map((c) => c.type)).toEqual(testCase.cardTypes);
      }

      // Shared trailing / leading topics on compound prompts
      const sharedTrailing = executeAgentTurn(
        store,
        conv.id,
        "Create a task about the Oslo flight and a note.",
        fixedNow,
      );
      expect(sharedTrailing.response.agent).toBe("TaskAgent");
      expect(
        sharedTrailing.response.cards.find((c) => c.type === "task")?.data.title.toLowerCase(),
      ).toContain("oslo flight");
      expect(
        sharedTrailing.response.cards.find((c) => c.type === "note")?.data.title.toLowerCase(),
      ).toContain("oslo flight");

      const sharedNoteFirst = executeAgentTurn(
        store,
        conv.id,
        "Save a note about the Kyoto hotels and a task",
        fixedNow,
      );
      expect(sharedNoteFirst.response.agent).toBe("NoteAgent");
      expect(
        sharedNoteFirst.response.cards.find((c) => c.type === "task")?.data.title.toLowerCase(),
      ).toContain("kyoto hotels");
      expect(
        sharedNoteFirst.response.cards.find((c) => c.type === "note")?.data.title.toLowerCase(),
      ).toContain("kyoto hotels");
    });

    it("resolves unquoted entity updates and completions across tasks, notes, and goals", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const t1 = executeAgentTurn(store, conv.id, "Mark Grocery shopping as pending", fixedNow);
      expect(t1.response.agent).toBe("TaskAgent");
      expect(store.searchTasks("Grocery shopping")[0]?.status).toBe("pending");

      const t2 = executeAgentTurn(store, conv.id, "Complete Fix login redirect bug", fixedNow);
      expect(t2.response.agent).toBe("TaskAgent");
      expect(store.searchTasks("Fix login redirect bug")[0]?.status).toBe("completed");

      const t3 = executeAgentTurn(store, conv.id, "Update Weekly reflection to add wins", fixedNow);
      expect(t3.response.agent).toBe("NoteAgent");
      expect(t3.response.cards[0]?.data.title).toBe("Weekly reflection");
      const reflectionNote = store
        .searchNotes("Weekly reflection")
        .find((n) => n.title === "Weekly reflection");
      expect(reflectionNote?.content).toContain("- wins");

      const t4 = executeAgentTurn(store, conv.id, "Check off Run 15K comfortably", fixedNow);
      expect(t4.response.agent).toBe("GoalAgent");
      const marathonGoal = store.searchGoals("Run a half marathon")[0];
      const m15k = marathonGoal.milestones.find((m) => m.title === "Run 15K comfortably");
      expect(m15k?.completed).toBe(true);
    });

    it("supports domain statistics, tag directory, tag filtering, goal search, and accurate high-priority filtering", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const taskStats = executeAgentTurn(store, conv.id, "Show task statistics", fixedNow);
      expect(taskStats.response.agent).toBe("TaskAgent");
      expect(assertValidTurnTrace(taskStats.fullContent, "TaskAgent").tools[0].toolName).toBe(
        "get_task_statistics",
      );
      expect(taskStats.response.markdown).toContain("Task Statistics");

      const noteStats = executeAgentTurn(store, conv.id, "How many notes do I have?", fixedNow);
      expect(noteStats.response.agent).toBe("NoteAgent");
      expect(assertValidTurnTrace(noteStats.fullContent, "NoteAgent").tools[0].toolName).toBe(
        "get_note_statistics",
      );

      const goalStats = executeAgentTurn(store, conv.id, "Goal stats", fixedNow);
      expect(goalStats.response.agent).toBe("GoalAgent");
      expect(assertValidTurnTrace(goalStats.fullContent, "GoalAgent").tools[0].toolName).toBe(
        "get_goal_statistics",
      );

      const allTags = executeAgentTurn(store, conv.id, "List all my tags", fixedNow);
      expect(allTags.response.agent).toBe("NoteAgent");
      expect(assertValidTurnTrace(allTags.fullContent, "NoteAgent").tools[0].toolName).toBe(
        "get_all_tags",
      );
      expect(allTags.response.markdown).toContain("architecture");

      const taggedNotes = executeAgentTurn(
        store,
        conv.id,
        "Show notes tagged architecture",
        fixedNow,
      );
      expect(taggedNotes.response.agent).toBe("NoteAgent");
      expect(taggedNotes.response.cards.length).toBeGreaterThanOrEqual(2);
      expect(
        taggedNotes.response.cards.every(
          (c) => c.type === "note" && c.data.tags.includes("architecture"),
        ),
      ).toBe(true);

      const taggedTasks = executeAgentTurn(
        store,
        conv.id,
        "Show tasks tagged engineering",
        fixedNow,
      );
      expect(taggedTasks.response.agent).toBe("TaskAgent");
      expect(taggedTasks.response.cards.length).toBeGreaterThanOrEqual(3);
      expect(
        taggedTasks.response.cards.every(
          (c) => c.type === "task" && c.data.tags.includes("engineering"),
        ),
      ).toBe(true);

      const goalSearch = executeAgentTurn(store, conv.id, "Search my goals for marathon", fixedNow);
      expect(goalSearch.response.agent).toBe("GoalAgent");
      expect(assertValidTurnTrace(goalSearch.fullContent, "GoalAgent").tools[0].toolName).toBe(
        "search_goals",
      );
      expect(goalSearch.response.cards.some((c) => c.data.title.includes("half marathon"))).toBe(
        true,
      );

      // High-priority label accuracy (never calls completed tasks "open")
      const allHigh = executeAgentTurn(store, conv.id, "Show high-priority tasks", fixedNow);
      expect(allHigh.response.markdown).not.toContain("open high-priority");
      expect(
        allHigh.response.cards.some((c) => c.type === "task" && c.data.status === "completed"),
      ).toBe(true);

      const openHigh = executeAgentTurn(store, conv.id, "Show open high-priority tasks", fixedNow);
      expect(openHigh.response.markdown).toContain("open high-priority");
      expect(
        openHigh.response.cards.every((c) => c.type === "task" && c.data.status !== "completed"),
      ).toBe(true);
    });
  });

  describe("crisp 7-step Auto Demo script against live DemoStore", () => {
    it("executes all 7 DEMO_STEPS cleanly and stays 100% duplicate-free across replays", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      expect(DEMO_STEPS).toHaveLength(7);

      const runFullDemo = () => {
        store.prepareAutoDemoRun();
        const conv = store.createConversation(AUTO_DEMO_CONVERSATION_TITLE);
        const results = DEMO_STEPS.map((step) =>
          executeAgentTurn(store, conv.id, step.prompt, fixedNow),
        );
        return { conv, results };
      };

      const firstRun = runFullDemo();
      for (const res of firstRun.results) {
        expect(extractRoutingInfo(res.fullContent)).toBeTruthy();
        assertValidTurnTrace(res.fullContent, res.response.agent);
      }
      expect(store.getMessages(firstRun.conv.id)).toHaveLength(DEMO_STEPS.length * 2);

      // Step 1: Create high-priority task "Book flight to Stockholm"
      expect(firstRun.results[0].response.agent).toBe("TaskAgent");
      const stockholmTask = store.searchTasks("Book flight to Stockholm")[0];
      expect(stockholmTask).toBeDefined();
      expect(stockholmTask.priority).toBe("high");
      expect(stockholmTask.tags).toEqual(expect.arrayContaining(["travel", "planning"]));
      expect(stockholmTask.dueDate).not.toBeNull();

      // Step 2: Personal note "Sweden Trip Packing List"
      expect(firstRun.results[1].response.agent).toBe("NoteAgent");
      const packingNote = store.searchNotes("Sweden Trip Packing List")[0];
      expect(packingNote).toBeDefined();
      expect(packingNote.category).toBe("personal");

      // Step 3: Goal "Learn Swedish Basics" with 4 milestones
      expect(firstRun.results[2].response.agent).toBe("GoalAgent");
      const swedishGoal = store.searchGoals("Learn Swedish Basics")[0];
      expect(swedishGoal).toBeDefined();
      expect(swedishGoal.milestones).toHaveLength(4);

      // Step 4: Mark "learn common greetings" milestone complete
      expect(firstRun.results[3].response.agent).toBe("GoalAgent");
      const updatedGoal = store.getGoalById(swedishGoal.id)!;
      expect(
        updatedGoal.milestones.find((m) => m.title.toLowerCase().includes("learn common greetings"))
          ?.completed,
      ).toBe(true);

      // Step 5: Cross-domain Sweden query finds task + note + goal with h2 headings (no skipped h3)
      expect(firstRun.results[4].response.agent).toBe("RouterAgent");
      expect(firstRun.results[4].response.markdown).toContain("## Tasks (");
      expect(firstRun.results[4].response.markdown).toContain("## Notes (");
      expect(firstRun.results[4].response.markdown).toContain("## Goals (");
      expect(firstRun.results[4].response.markdown).not.toContain("### ");
      const step5Cards = parseMessageContent(firstRun.results[4].fullContent);
      expect(step5Cards.some((s) => s.type === "task-card")).toBe(true);
      expect(step5Cards.some((s) => s.type === "note-card")).toBe(true);
      expect(step5Cards.some((s) => s.type === "goal-card")).toBe(true);

      // Step 6: Update packing list note with "thermal socks and a beanie"
      expect(firstRun.results[5].response.agent).toBe("NoteAgent");
      expect(store.getNoteById(packingNote.id)?.content).toContain("thermal socks and a beanie");

      // Step 7: Mark "Book flight to Stockholm" as done
      expect(firstRun.results[6].response.agent).toBe("TaskAgent");
      expect(store.getTaskById(stockholmTask.id)?.status).toBe("completed");

      // Replay Auto Demo a second time — ZERO duplicate entities or conversations
      runFullDemo();
      expect(store.searchTasks("Book flight to Stockholm")).toHaveLength(1);
      expect(store.searchNotes("Sweden Trip Packing List")).toHaveLength(1);
      expect(store.searchGoals("Learn Swedish Basics")).toHaveLength(1);
      expect(
        store.listConversations().filter((c) => c.title === AUTO_DEMO_CONVERSATION_TITLE),
      ).toHaveLength(1);
    });
  });

  describe("welcome suggestions and quick actions", () => {
    it("handles all 4 primary suggestions and all 6 natural quick actions cleanly", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      expect(PRIMARY_SUGGESTIONS).toHaveLength(4);
      expect(QUICK_ACTIONS).toHaveLength(6);

      for (const suggestion of PRIMARY_SUGGESTIONS) {
        const res = executeAgentTurn(store, conv.id, suggestion.prompt, fixedNow);
        expect(extractRoutingInfo(res.fullContent)).toBeTruthy();
        assertValidTurnTrace(res.fullContent, res.response.agent);
        expect(res.response.markdown.length).toBeGreaterThan(15);
      }

      for (const action of QUICK_ACTIONS) {
        const res = executeAgentTurn(store, conv.id, action.prompt, fixedNow);
        expect(extractRoutingInfo(res.fullContent)).toBeTruthy();
        assertValidTurnTrace(res.fullContent, res.response.agent);
        expect(res.response.markdown.length).toBeGreaterThan(10);
      }

      const pushupGoal = store.searchGoals("Do 50 pushups")[0];
      expect(pushupGoal).toBeDefined();
      expect(pushupGoal.category).toBe("fitness");
      expect(pushupGoal.milestones).toHaveLength(5);

      const meetingNotes = store.listNotes({ category: "meeting" }).data;
      expect(meetingNotes.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("adversarial routing & edge-case regressions", () => {
    it("creates entities instead of returning stats when create prompts contain metrics/breakdown/count", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const taskRes = executeAgentTurn(
        store,
        conv.id,
        "Create a task to add metrics dashboard",
        fixedNow,
      );
      expect(taskRes.response.agent).toBe("TaskAgent");
      expect(taskRes.response.tools[0]?.toolName).toBe("create_task");
      expect(taskRes.response.cards[0]?.data.title).toBe("Add metrics dashboard");

      const noteRes = executeAgentTurn(
        store,
        conv.id,
        "Create a note about sprint breakdown",
        fixedNow,
      );
      expect(noteRes.response.agent).toBe("NoteAgent");
      expect(noteRes.response.tools[0]?.toolName).toBe("create_note");
      expect(noteRes.response.cards).toHaveLength(1);

      const goalRes = executeAgentTurn(
        store,
        conv.id,
        "Create a goal to count daily calories",
        fixedNow,
      );
      expect(goalRes.response.agent).toBe("GoalAgent");
      expect(goalRes.response.tools[0]?.toolName).toBe("create_goal");
      expect(goalRes.response.cards[0]?.data.title).toBe("Count daily calories");
    });

    it("keeps newly created tasks pending when quoted titles contain status or priority words", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const taxRes = executeAgentTurn(
        store,
        conv.id,
        "Create a task called 'Complete tax return'",
        fixedNow,
      );
      expect(taxRes.response.cards[0]?.type).toBe("task");
      if (taxRes.response.cards[0]?.type === "task") {
        expect(taxRes.response.cards[0].data.title).toBe("Complete tax return");
        expect(taxRes.response.cards[0].data.status).toBe("pending");
        expect(taxRes.response.cards[0].data.priority).toBe("normal");
      }

      const urgentRes = executeAgentTurn(
        store,
        conv.id,
        "Create a task called \u201cHandle urgent client request\u201d",
        fixedNow,
      );
      if (urgentRes.response.cards[0]?.type === "task") {
        expect(urgentRes.response.cards[0].data.priority).toBe("normal");
        expect(urgentRes.response.cards[0].data.status).toBe("pending");
      }
    });

    it("handles standalone negations as safe no-op confirmations without mutating store", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();
      const tasksBefore = store.listTasks({ limit: 100 }).total;

      const noCreate = executeAgentTurn(store, conv.id, "Don't create a task", fixedNow);
      expect(noCreate.response.agent).toBe("RouterAgent");
      expect(noCreate.response.tools).toHaveLength(0);
      expect(store.listTasks({ limit: 100 }).total).toBe(tasksBefore);

      const noDelete = executeAgentTurn(
        store,
        conv.id,
        "Don't delete 'Grocery shopping'",
        fixedNow,
      );
      expect(noDelete.response.agent).toBe("RouterAgent");
      expect(noDelete.response.tools).toHaveLength(0);
      expect(store.searchTasks("Grocery shopping")).toHaveLength(1);
    });

    it("handles 0-milestone goal progress cleanly, polishes 'other' goal reply copy, and asks before mutating ordinal milestones without context", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      // Polished reply copy for "other" category goals
      const swedishRes = executeAgentTurn(
        store,
        conv.id,
        'Create a goal called "Learn Swedish Basics"',
        fixedNow,
      );
      expect(swedishRes.response.markdown).toContain("Created goal **Learn Swedish Basics**");
      expect(swedishRes.response.markdown).not.toContain("**other** goal");

      // 0-milestone progress query
      const progressRes = executeAgentTurn(
        store,
        conv.id,
        'What is my progress on "Learn Swedish Basics"?',
        fixedNow,
      );
      expect(progressRes.response.markdown).toContain("No milestones added yet.");
      expect(progressRes.response.markdown).not.toContain("All **0** milestones are complete");

      // Fresh conversation with no context goal: must NOT silently mutate allGoals[0]
      const freshConv = store.createConversation();
      const firstGoalBefore = store.listGoals({ limit: 100 }).data[0];
      const firstMilestoneBefore = firstGoalBefore.milestones[0]?.completed;

      const ambiguousRes = executeAgentTurn(
        store,
        freshConv.id,
        "mark the first milestone complete",
        fixedNow,
      );
      expect(ambiguousRes.response.agent).toBe("GoalAgent");
      expect(ambiguousRes.response.markdown.toLowerCase()).toContain("which goal");
      expect(store.getGoalById(firstGoalBefore.id)?.milestones[0]?.completed).toBe(
        firstMilestoneBefore,
      );
    });

    it("matches Unicode titles and topics across domains cleanly", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      store.createTask({ title: "Book train to Malmö", tags: ["malmö"] });
      store.createNote({
        title: "Göteborg coffee spots",
        content: "Visit Haga neighborhood",
        category: "personal",
        tags: ["göteborg"],
      });

      const malmoSearch = executeAgentTurn(
        store,
        conv.id,
        "What tasks and notes do I have related to Malmö?",
        fixedNow,
      );
      expect(malmoSearch.response.agent).toBe("RouterAgent");
      expect(malmoSearch.response.cards.some((c) => c.data.title.includes("Malmö"))).toBe(true);

      const goteborgSearch = executeAgentTurn(
        store,
        conv.id,
        "Search everything related to Göteborg",
        fixedNow,
      );
      expect(goteborgSearch.response.cards.some((c) => c.data.title.includes("Göteborg"))).toBe(
        true,
      );
    });

    it("applies quoted tags ONLY to the named task without touching unrelated tasks or changing status", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const authTaskBefore = store.searchTasks("Write unit tests for auth module")[0];
      const launchTaskBefore = store.searchTasks("Prepare Q2 launch presentation")[0];
      const groceryBefore = store.searchTasks("Grocery shopping")[0];
      expect(authTaskBefore).toBeDefined();
      expect(launchTaskBefore).toBeDefined();
      expect(groceryBefore).toBeDefined();

      const res = executeAgentTurn(
        store,
        conv.id,
        'Tag "Grocery shopping" with tags "auth" and "launch"',
        fixedNow,
      );
      expect(res.response.agent).toBe("TaskAgent");
      expect(res.response.tools.map((t) => t.toolName)).toEqual(["update_task"]);
      expect(res.response.cards).toHaveLength(1);
      expect(res.response.cards[0].data.id).toBe(groceryBefore.id);

      const groceryAfter = store.getTaskById(groceryBefore.id)!;
      expect(groceryAfter.tags).toEqual(expect.arrayContaining(["auth", "launch"]));
      expect(groceryAfter.status).toBe(groceryBefore.status);

      // Unrelated tasks whose titles contain "auth" and "launch" must be untouched
      expect(store.getTaskById(authTaskBefore.id)?.status).toBe(authTaskBefore.status);
      expect(store.getTaskById(launchTaskBefore.id)?.status).toBe(launchTaskBefore.status);

      // Dotted tags inside quoted lists also parse intact
      const dottedRes = executeAgentTurn(
        store,
        conv.id,
        'Tag "Grocery shopping" with tags "v2.3" and "deploy"',
        fixedNow,
      );
      expect(dottedRes.response.agent).toBe("TaskAgent");
      expect(store.getTaskById(groceryBefore.id)?.tags).toEqual(
        expect.arrayContaining(["v2.3", "deploy"]),
      );
    });

    it("handles invalid ISO dates and huge relative offsets gracefully without throwing", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const badIso = executeAgentTurn(
        store,
        conv.id,
        'Create a task called "Leap check" due 2026-02-30',
        fixedNow,
      );
      expect(badIso.response.agent).toBe("TaskAgent");
      expect(badIso.response.cards[0]?.type).toBe("task");
      if (badIso.response.cards[0]?.type === "task") {
        expect(badIso.response.cards[0].data.dueDate).toBeNull();
      }

      const hugeOffset = executeAgentTurn(
        store,
        conv.id,
        'Create a task called "Far future check" in 999999 days',
        fixedNow,
      );
      expect(hugeOffset.response.agent).toBe("TaskAgent");
      if (hugeOffset.response.cards[0]?.type === "task") {
        expect(hugeOffset.response.cards[0].data.dueDate).toBeNull();
      }
    });

    it("creates entities when create prompts contain read or destructive verbs and supports article-less creates", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const dentist = executeAgentTurn(store, conv.id, "Add a task to find a dentist", fixedNow);
      expect(dentist.response.agent).toBe("TaskAgent");
      expect(dentist.response.tools[0]?.toolName).toBe("create_task");
      expect(dentist.response.cards[0]?.data.title).toBe("Find a dentist");

      const listApis = executeAgentTurn(store, conv.id, "Add a task to list APIs", fixedNow);
      expect(listApis.response.agent).toBe("TaskAgent");
      expect(listApis.response.tools[0]?.toolName).toBe("create_task");
      expect(listApis.response.cards[0]?.data.title).toBe("List APIs");

      const mentor = executeAgentTurn(store, conv.id, "Add a goal to find a mentor", fixedNow);
      expect(mentor.response.agent).toBe("GoalAgent");
      expect(mentor.response.tools[0]?.toolName).toBe("create_goal");
      expect(mentor.response.cards[0]?.data.title).toBe("Find a mentor");

      const showUp = executeAgentTurn(store, conv.id, "New goal: show up every day", fixedNow);
      expect(showUp.response.agent).toBe("GoalAgent");
      expect(showUp.response.tools[0]?.toolName).toBe("create_goal");
      expect(showUp.response.cards[0]?.data.title).toBe("Show up every day");

      const readmeTask = executeAgentTurn(
        store,
        conv.id,
        "Add task: update project README",
        fixedNow,
      );
      expect(readmeTask.response.agent).toBe("TaskAgent");
      expect(readmeTask.response.tools[0]?.toolName).toBe("create_task");
      expect(readmeTask.response.cards[0]?.data.title).toBe("Update project README");

      const noteCountBefore = store.listNotes({ limit: 100 }).total;
      const deleteLogsNote = executeAgentTurn(
        store,
        conv.id,
        "Save note: delete old logs",
        fixedNow,
      );
      expect(deleteLogsNote.response.agent).toBe("NoteAgent");
      expect(deleteLogsNote.response.tools[0]?.toolName).toBe("create_note");
      expect(store.listNotes({ limit: 100 }).total).toBe(noteCountBefore + 1);

      // Trailing prepositional dates stripped from unquoted titles when due date is extracted
      const mondayTask = executeAgentTurn(
        store,
        conv.id,
        "Add a task to call dentist on Monday",
        fixedNow,
      );
      expect(mondayTask.response.cards[0]?.type).toBe("task");
      if (mondayTask.response.cards[0]?.type === "task") {
        expect(mondayTask.response.cards[0].data.title).toBe("Call dentist");
        expect(mondayTask.response.cards[0].data.dueDate).toBe("2026-04-20T00:00:00.000Z");
      }

      const nextFriTask = executeAgentTurn(
        store,
        conv.id,
        "Add a task to submit report next Friday",
        fixedNow,
      );
      if (nextFriTask.response.cards[0]?.type === "task") {
        expect(nextFriTask.response.cards[0].data.title).toBe("Submit report");
        expect(nextFriTask.response.cards[0].data.dueDate).toBe("2026-04-24T00:00:00.000Z");
      }
    });

    it("never deletes or mutates active entities on mid-sentence negations", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const created = executeAgentTurn(
        store,
        conv.id,
        'Create a task called "Keep this task safe"',
        fixedNow,
      );
      const taskId = created.response.cards[0].data.id;

      const neg1 = executeAgentTurn(store, conv.id, "Wait, don't delete that", fixedNow);
      expect(neg1.response.tools).toHaveLength(0);
      expect(store.getTaskById(taskId)).not.toBeNull();

      const neg2 = executeAgentTurn(
        store,
        conv.id,
        "Actually, hold on, don't mark it done",
        fixedNow,
      );
      expect(neg2.response.tools).toHaveLength(0);
      expect(store.getTaskById(taskId)?.status).toBe("pending");
    });

    it("supports natural cross-domain search, status/priority/category filters, note moves, missing-target feedback, and description follow-ups", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      // Cross-domain search phrasings
      const pgSearch = executeAgentTurn(store, conv.id, "Search for postgres", fixedNow);
      expect(pgSearch.response.agent).toBe("RouterAgent");
      expect(pgSearch.response.cards.some((c) => c.data.title.includes("PostgreSQL"))).toBe(true);

      store.createNote({
        title: "Docker tips",
        content: "docker compose up -d",
        category: "reference",
        tags: ["docker"],
      });
      const dockerSearch = executeAgentTurn(store, conv.id, "Find docker", fixedNow);
      expect(dockerSearch.response.agent).toBe("RouterAgent");
      expect(dockerSearch.response.cards.some((c) => c.data.title.includes("Docker"))).toBe(true);

      store.createTask({ title: "Sweden visa check", tags: ["sweden"] });
      const swedenAcross = executeAgentTurn(
        store,
        conv.id,
        "Find Sweden across everything",
        fixedNow,
      );
      expect(swedenAcross.response.agent).toBe("RouterAgent");
      expect(swedenAcross.response.cards.some((c) => c.data.title.includes("Sweden"))).toBe(true);

      // Goal status & category filters
      const completedGoals = executeAgentTurn(store, conv.id, "Show my completed goals", fixedNow);
      expect(completedGoals.response.agent).toBe("GoalAgent");
      expect(completedGoals.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        completedGoals.response.cards.every(
          (c) => c.type === "goal" && c.data.status === "completed",
        ),
      ).toBe(true);

      const abandonedGoals = executeAgentTurn(store, conv.id, "Show my abandoned goals", fixedNow);
      expect(abandonedGoals.response.agent).toBe("GoalAgent");
      expect(abandonedGoals.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        abandonedGoals.response.cards.every(
          (c) => c.type === "goal" && c.data.status === "abandoned",
        ),
      ).toBe(true);

      const fitnessGoals = executeAgentTurn(store, conv.id, "Show my fitness goals", fixedNow);
      expect(fitnessGoals.response.agent).toBe("GoalAgent");
      expect(fitnessGoals.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        fitnessGoals.response.cards.every(
          (c) => c.type === "goal" && c.data.category === "fitness",
        ),
      ).toBe(true);

      // Task low & normal priority filters
      const lowTasks = executeAgentTurn(store, conv.id, "Show my low priority tasks", fixedNow);
      expect(lowTasks.response.agent).toBe("TaskAgent");
      expect(lowTasks.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        lowTasks.response.cards.every((c) => c.type === "task" && c.data.priority === "low"),
      ).toBe(true);

      const normalTasks = executeAgentTurn(
        store,
        conv.id,
        "Show my normal priority tasks",
        fixedNow,
      );
      expect(normalTasks.response.agent).toBe("TaskAgent");
      expect(normalTasks.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        normalTasks.response.cards.every((c) => c.type === "task" && c.data.priority === "normal"),
      ).toBe(true);

      // Note category queries without show/list
      const meetingNotes = executeAgentTurn(
        store,
        conv.id,
        "What meeting notes do I have?",
        fixedNow,
      );
      expect(meetingNotes.response.agent).toBe("NoteAgent");
      expect(meetingNotes.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        meetingNotes.response.cards.every(
          (c) => c.type === "note" && c.data.category === "meeting",
        ),
      ).toBe(true);

      const refNotes = executeAgentTurn(store, conv.id, "Find my reference notes", fixedNow);
      expect(refNotes.response.agent).toBe("NoteAgent");
      expect(refNotes.response.cards.length).toBeGreaterThanOrEqual(1);
      expect(
        refNotes.response.cards.every((c) => c.type === "note" && c.data.category === "reference"),
      ).toBe(true);

      // Move named note to category (including overriding title keyword "reflection")
      const moveNote = executeAgentTurn(
        store,
        conv.id,
        'Move "Weekly reflection" to meeting',
        fixedNow,
      );
      expect(moveNote.response.agent).toBe("NoteAgent");
      expect(store.searchNotes("Weekly reflection")[0]?.category).toBe("meeting");

      const moveToGeneral = executeAgentTurn(
        store,
        conv.id,
        'Move "Weekly reflection" to general',
        fixedNow,
      );
      expect(moveToGeneral.response.agent).toBe("NoteAgent");
      expect(store.searchNotes("Weekly reflection")[0]?.category).toBe("general");

      // Nonexistent named note/task updates report not-found cleanly instead of creating or dumping lists
      const noteTotalBefore = store.listNotes({ limit: 100 }).total;
      const missingNote = executeAgentTurn(
        store,
        conv.id,
        'Update "No such note" to add "hello"',
        fixedNow,
      );
      expect(missingNote.response.agent).toBe("NoteAgent");
      expect(missingNote.response.cards).toHaveLength(0);
      expect(missingNote.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.listNotes({ limit: 100 }).total).toBe(noteTotalBefore);

      const missingTask = executeAgentTurn(store, conv.id, 'Mark "No such task" as done', fixedNow);
      expect(missingTask.response.agent).toBe("TaskAgent");
      expect(missingTask.response.cards).toHaveLength(0);
      expect(missingTask.response.markdown.toLowerCase()).toContain("couldn't find");

      // Pronoun description follow-up never creates a garbage task
      const activeTaskTurn = executeAgentTurn(
        store,
        conv.id,
        'Create a task called "Review hotel options"',
        fixedNow,
      );
      const activeTaskId = activeTaskTurn.response.cards[0].data.id;
      const taskCountBeforeDesc = store.listTasks({ limit: 100 }).total;

      const bareDesc = executeAgentTurn(store, conv.id, "Add a description to it", fixedNow);
      expect(bareDesc.response.agent).toBe("TaskAgent");
      expect(store.listTasks({ limit: 100 }).total).toBe(taskCountBeforeDesc);
      expect(store.searchTasks("A description to it")).toHaveLength(0);

      const withDesc = executeAgentTurn(
        store,
        conv.id,
        'Add a description "Compare central Stockholm hotels" to it',
        fixedNow,
      );
      expect(withDesc.response.agent).toBe("TaskAgent");
      expect(store.getTaskById(activeTaskId)?.description).toBe("Compare central Stockholm hotels");
    });

    it("handles GoalAgent missing milestone target/title and unquoted update not-found without mutating goals", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();
      const goalsBefore = store.listGoals({ limit: 100 }).total;
      const marathonBefore = store.searchGoals("Run a half marathon")[0];
      const marathonMilestonesBefore = marathonBefore.milestones.length;

      // Missing target goal must not fall through and create a bogus Goal named "Run 20K"
      const missingTarget = executeAgentTurn(
        store,
        conv.id,
        'Add a milestone "Run 20K" to "Nonexistent Goal"',
        fixedNow,
      );
      expect(missingTarget.response.agent).toBe("GoalAgent");
      expect(missingTarget.response.cards).toHaveLength(0);
      expect(missingTarget.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.listGoals({ limit: 100 }).total).toBe(goalsBefore);
      expect(store.searchGoals("Run 20K")).toHaveLength(0);

      // Missing milestone title must not append 'To "Run a half marathon"' onto the goal
      const missingTitle = executeAgentTurn(
        store,
        conv.id,
        'Add a milestone to "Run a half marathon"',
        fixedNow,
      );
      expect(missingTitle.response.agent).toBe("GoalAgent");
      expect(missingTitle.response.cards).toHaveLength(0);
      expect(store.getGoalById(marathonBefore.id)?.milestones.length).toBe(
        marathonMilestonesBefore,
      );

      // Unquoted rename/abandon of a nonexistent goal reports not-found instead of listing active/abandoned goals
      const missingRename = executeAgentTurn(
        store,
        conv.id,
        'Rename Nonexistent Goal to "Read 50 books"',
        fixedNow,
      );
      expect(missingRename.response.agent).toBe("GoalAgent");
      expect(missingRename.response.cards).toHaveLength(0);
      expect(missingRename.response.markdown.toLowerCase()).toContain("couldn't find");

      const missingAbandon = executeAgentTurn(store, conv.id, "Abandon Nonexistent Goal", fixedNow);
      expect(missingAbandon.response.agent).toBe("GoalAgent");
      expect(missingAbandon.response.cards).toHaveLength(0);
      expect(missingAbandon.response.markdown.toLowerCase()).toContain("couldn't find");
    });

    it("appends the added text (never the note title) for leading Add <text> to <note> phrasing and reports missing target note cleanly", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const created = store.createNote({
        title: "Sweden Trip Packing List",
        content: "Passport, warm layers",
        category: "personal",
        tags: ["travel"],
      });

      const appended = executeAgentTurn(
        store,
        conv.id,
        'Add "thermal socks" to "Sweden Trip Packing List"',
        fixedNow,
      );
      expect(appended.response.agent).toBe("NoteAgent");
      const updated = store.getNoteById(created.id);
      expect(updated?.content).toContain("thermal socks");
      expect(updated?.content).not.toContain("Sweden Trip Packing List");

      const missingTarget = executeAgentTurn(
        store,
        conv.id,
        'Add "thermal socks" to "No such note"',
        fixedNow,
      );
      expect(missingTarget.response.agent).toBe("NoteAgent");
      expect(missingTarget.response.cards).toHaveLength(0);
      expect(missingTarget.response.markdown).toContain("No such note");
      expect(missingTarget.response.markdown).not.toContain('"thermal socks"');
    });

    it("prevents quoted pronoun phrases from hijacking active entity context and resolves target quote on description updates", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const taskA = store.createTask({ title: "Task A", priority: "normal" });
      // Bind active conversation context to a second task ("Task B")
      const createdB = executeAgentTurn(store, conv.id, 'Create a task called "Task B"', fixedNow);
      const taskBId = createdB.response.cards[0].data.id;

      // Quoted pronoun phrase in rename payload must rename Task A, NOT Task B
      executeAgentTurn(store, conv.id, 'Rename "Task A" to "Finish it"', fixedNow);
      expect(store.getTaskById(taskA.id)?.title).toBe("Finish it");
      expect(store.getTaskById(taskBId)?.title).toBe("Task B");

      // Deleting a quoted title containing a pronoun phrase must delete that exact task, NOT Task B
      const makeIt = store.createTask({ title: "Make it happen", priority: "normal" });
      executeAgentTurn(store, conv.id, 'Delete "Make it happen"', fixedNow);
      expect(store.getTaskById(makeIt.id)).toBeNull();
      expect(store.getTaskById(taskBId)).not.toBeNull();

      // Deleting a nonexistent quoted title containing a pronoun must NOT delete Task B
      const missingDelete = executeAgentTurn(store, conv.id, 'Delete "Fix it later"', fixedNow);
      expect(missingDelete.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.getTaskById(taskBId)).not.toBeNull();

      // Add description "<text>" to "<target>" resolves target even when payload comes first
      const deployTask = store.createTask({ title: "Deploy auth", priority: "high" });
      executeAgentTurn(
        store,
        conv.id,
        'Add description "Verify OAuth tokens" to "Deploy auth"',
        fixedNow,
      );
      expect(store.getTaskById(deployTask.id)?.description).toBe("Verify OAuth tokens");
      expect(store.getTaskById(taskBId)?.description).toBeNull();

      // Missing target with pronoun inside description must NOT overwrite Task B
      const missingDesc = executeAgentTurn(
        store,
        conv.id,
        'Add description "Check it weekly" to "No such task"',
        fixedNow,
      );
      expect(missingDesc.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.getTaskById(taskBId)?.description).toBeNull();
    });

    it("creates goals when milestones contain complete/finish/done and titles unquoted notes without mistaking tags or content for the title", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const aspirationalGoal = executeAgentTurn(
        store,
        conv.id,
        "I want to read 12 books with milestones: finish 3 books, finish 6 books, finish 12 books",
        fixedNow,
      );
      expect(aspirationalGoal.response.agent).toBe("GoalAgent");
      expect(aspirationalGoal.response.tools[0]?.toolName).toBe("create_goal");
      expect(aspirationalGoal.response.cards).toHaveLength(1);

      const setGoal = executeAgentTurn(
        store,
        conv.id,
        "Set a goal to run a marathon with milestones: complete 5K, complete 10K, finish race",
        fixedNow,
      );
      expect(setGoal.response.agent).toBe("GoalAgent");
      expect(setGoal.response.tools[0]?.toolName).toBe("create_goal");
      expect(setGoal.response.cards).toHaveLength(1);

      const taggedNote = executeAgentTurn(
        store,
        conv.id,
        'Save a note about API caching with tags "backend" and "redis"',
        fixedNow,
      );
      expect(taggedNote.response.agent).toBe("NoteAgent");
      expect(taggedNote.response.cards[0]?.type).toBe("note");
      if (taggedNote.response.cards[0]?.type === "note") {
        expect(taggedNote.response.cards[0].data.title).toBe("API caching");
        expect(taggedNote.response.cards[0].data.tags).toEqual(["backend", "redis"]);
      }

      const contentNote = executeAgentTurn(
        store,
        conv.id,
        'Save a note about Auth with content "Use PKCE"',
        fixedNow,
      );
      expect(contentNote.response.agent).toBe("NoteAgent");
      expect(contentNote.response.cards[0]?.type).toBe("note");
      if (contentNote.response.cards[0]?.type === "note") {
        expect(contentNote.response.cards[0].data.title).toBe("Auth");
        expect(contentNote.response.cards[0].data.content).toBe("Use PKCE");
      }
    });

    it("never falls through from an unmatched quoted target or scans quoted payloads to mutate unrelated entities", () => {
      const store = createDemoStore({ storage: null, now: () => fixedNow });
      const conv = store.createConversation();

      const stagingTask = store.searchTasks("Deploy v2.3 to staging")[0];
      const stagingDescBefore = stagingTask.description;
      const groceryTask = store.searchTasks("Grocery shopping")[0];
      const loginTask = store.searchTasks("Fix login redirect bug")[0];
      const launchTask = store.searchTasks("Prepare Q2 launch presentation")[0];

      // Missing quoted task with payload matching an existing task must not mutate the existing task
      const missingDescPayload = executeAgentTurn(
        store,
        conv.id,
        'Add description "Deploy v2.3 to staging" to "No such task"',
        fixedNow,
      );
      expect(missingDescPayload.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.getTaskById(stagingTask.id)?.description).toBe(stagingDescBefore);

      // Missing quoted rename target with payload matching an existing task must not rename it
      const missingRenamePayload = executeAgentTurn(
        store,
        conv.id,
        'Rename "No such task" to "Grocery shopping"',
        fixedNow,
      );
      expect(missingRenamePayload.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.getTaskById(groceryTask.id)?.title).toBe("Grocery shopping");

      // Unquoted target with a longer quoted payload matching another task must rename the unquoted target
      executeAgentTurn(
        store,
        conv.id,
        'Rename Fix login redirect bug to "Prepare Q2 launch presentation"',
        fixedNow,
      );
      expect(store.getTaskById(loginTask.id)?.title).toBe("Prepare Q2 launch presentation");
      expect(store.getTaskById(launchTask.id)?.title).toBe("Prepare Q2 launch presentation");

      // Ordinal milestone toggle with explicit nonexistent goal quote must NOT mutate active context goal
      const marathon = store.searchGoals("Run a half marathon")[0];
      const firstMilestoneBefore = marathon.milestones[0].completed;
      // Bind active context to marathon and verify target-first description update actually persists
      executeAgentTurn(
        store,
        conv.id,
        'Update "Run a half marathon" description to "21K"',
        fixedNow,
      );
      expect(store.getGoalById(marathon.id)?.description).toBe("21K");

      const missingGoalOrdinal = executeAgentTurn(
        store,
        conv.id,
        'Mark the first milestone of "No such goal" complete',
        fixedNow,
      );
      expect(missingGoalOrdinal.response.markdown.toLowerCase()).toContain("couldn't find");
      expect(store.getGoalById(marathon.id)?.milestones[0].completed).toBe(firstMilestoneBefore);

      // "Set the description of X to Y" and target-first 'Set "X"\'s description to "Y"' both persist
      const authTask = store.createTask({ title: "Deploy auth", description: "Original" });
      executeAgentTurn(
        store,
        conv.id,
        'Set the description of "Deploy auth" to "Use PKCE"',
        fixedNow,
      );
      expect(store.getTaskById(authTask.id)?.description).toBe("Use PKCE");

      executeAgentTurn(
        store,
        conv.id,
        'Set "Deploy auth"\'s description to "OAuth 2.1 + PKCE"',
        fixedNow,
      );
      expect(store.getTaskById(authTask.id)?.description).toBe("OAuth 2.1 + PKCE");

      const bareDescOf = executeAgentTurn(
        store,
        conv.id,
        'Set the description of "Deploy auth"',
        fixedNow,
      );
      expect(bareDescOf.response.markdown.toLowerCase()).toContain("description");
      expect(store.getTaskById(authTask.id)?.description).toBe("OAuth 2.1 + PKCE");

      // Exact title matches must beat newer longer substring titles in TaskAgent updates and GoalAgent milestone lookup
      let tick = fixedNow.getTime();
      const timedStore = createDemoStore({
        storage: null,
        now: () => {
          tick += 1000;
          return new Date(tick);
        },
      });
      const timedConv = timedStore.createConversation();
      const exactDeployTask = timedStore.createTask({ title: "Deploy", status: "pending" });
      const longerDeployTask = timedStore.createTask({
        title: "Deploy v2.3 to staging",
        status: "pending",
      });
      executeAgentTurn(timedStore, timedConv.id, 'Mark "Deploy" as completed', fixedNow);
      expect(timedStore.getTaskById(exactDeployTask.id)?.status).toBe("completed");
      expect(timedStore.getTaskById(longerDeployTask.id)?.status).toBe("pending");

      const goalWithLongerFirst = timedStore.createGoal({
        title: "Longer milestone goal",
        milestones: [{ title: "Run 5K without stopping", completed: false, sortOrder: 0 }],
      });
      const goalWithExactLater = timedStore.createGoal({
        title: "Exact milestone goal",
        milestones: [{ title: "Run 5K", completed: false, sortOrder: 0 }],
      });
      executeAgentTurn(timedStore, timedConv.id, 'Complete milestone "Run 5K"', fixedNow);
      expect(timedStore.getGoalById(goalWithExactLater.id)?.milestones[0].completed).toBe(true);
      expect(timedStore.getGoalById(goalWithLongerFirst.id)?.milestones[0].completed).toBe(false);

      // Domain-prefixed rename with internal "to" and domain-prefixed description updates + no-op clarification
      const stockholmTask = timedStore.createTask({
        title: "Book flight to Stockholm",
        description: null,
      });
      executeAgentTurn(
        timedStore,
        timedConv.id,
        'Set the description of the task "Book flight to Stockholm" to "Direct SAS flight"',
        fixedNow,
      );
      expect(timedStore.getTaskById(stockholmTask.id)?.description).toBe("Direct SAS flight");

      executeAgentTurn(
        timedStore,
        timedConv.id,
        'Rename the task "Book flight to Stockholm" to "Book SAS flight"',
        fixedNow,
      );
      expect(timedStore.getTaskById(stockholmTask.id)?.title).toBe("Book SAS flight");

      const swedishGoal = timedStore.createGoal({ title: "Learn Swedish Basics" });
      executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update the description for the goal "Learn Swedish Basics" to "Focus on speaking"',
        fixedNow,
      );
      expect(timedStore.getGoalById(swedishGoal.id)?.description).toBe("Focus on speaking");

      // Bare no-op update prompt asks for clarification instead of executing an empty write
      const noopTaskUpdate = executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update task "Book SAS flight"',
        fixedNow,
      );
      expect(noopTaskUpdate.response.tools[0]?.access).toBe("read");
      expect(noopTaskUpdate.response.markdown.toLowerCase()).toContain(
        "what would you like to change",
      );

      const noopGoalUpdate = executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update goal "Learn Swedish Basics"',
        fixedNow,
      );
      expect(noopGoalUpdate.response.tools[0]?.access).toBe("read");
      expect(noopGoalUpdate.response.markdown.toLowerCase()).toContain(
        "what would you like to change",
      );

      // Bare no-op note and multi-task updates clarify without writing; 2-quote append on empty note has no leading comma
      const emptyNote = timedStore.createNote({
        title: "Blank Scratchpad",
        content: "",
        category: "personal",
        tags: [],
      });
      const noopNoteUpdate = executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update "Blank Scratchpad"',
        fixedNow,
      );
      expect(noopNoteUpdate.response.tools[0]?.access).toBe("read");
      expect(noopNoteUpdate.response.markdown.toLowerCase()).toContain(
        "what would you like to change",
      );

      executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update "Blank Scratchpad" "First line"',
        fixedNow,
      );
      expect(timedStore.getNoteById(emptyNote.id)?.content).toBe("First line");

      const noopBatchTask = executeAgentTurn(
        timedStore,
        timedConv.id,
        'Update "Book SAS flight" and "Deploy"',
        fixedNow,
      );
      expect(noopBatchTask.response.tools[0]?.access).toBe("read");
      expect(noopBatchTask.response.markdown.toLowerCase()).toContain(
        "what would you like to change",
      );

      // Quote-only Turn 1 message does not throw during conversation auto-titling
      const untitledConv = timedStore.createConversation();
      const quoteOnlyTurn = executeAgentTurn(timedStore, untitledConv.id, '""', fixedNow);
      expect(quoteOnlyTurn.conversationId).toBe(untitledConv.id);
      expect(timedStore.getConversation(untitledConv.id)?.title).toBeTruthy();
    });
  });
});
