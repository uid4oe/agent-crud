import type { AgentTraceToolCall } from "../../../types";
import type { DemoStore } from "../../demo-store";
import {
  expandSearchTerms,
  extractQuotedStrings,
  formatShortDueDate,
  GREETING_PATTERN,
  isTaskOverdue,
  matchesAnyTerm,
  parseCompoundCreation,
} from "../parsers";
import {
  type AgentName,
  type AgentResponse,
  type CompoundCreationMatch,
  type ConversationContext,
  createToolCall,
  domainToAgent,
  type EntityCard,
  type EntityDomain,
} from "../types";
import { runGoalDelegate } from "./goal.delegate";
import { runNoteDelegate } from "./note.delegate";
import { runTaskDelegate } from "./task.delegate";

const GENERIC_CROSS_DOMAIN_STOP =
  /^(?:everything|all|anything|items?|my\s+workspace|workspace|tasks?|notes?|goals?)$/i;

function extractCrossDomainTopic(prompt: string): string | null {
  const quoted = extractQuotedStrings(prompt);
  if (quoted.length > 0) {
    return quoted[0];
  }

  const patterns = [
    /\brelated\s+to\s+([\p{L}\p{N}\s._-]+?)(?:\s+across|[?!.]|$)/iu,
    /\babout\s+([\p{L}\p{N}\s._-]+?)(?:\s+across|[?!.]|$)/iu,
    /\b(?:search|find)\s+(?:everything\s+|across\s+(?:everything|all|my\s+workspace|workspace)\s+)?(?:for|matching|with)\s+([\p{L}\p{N}\s._-]+?)(?:\s+across|[?!.]|$)/iu,
    /\b(?:search|find)\s+(?:my\s+)?([\p{L}\p{N}\s._-]+?)(?:\s+across\b|[?!.]|$)/iu,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(prompt);
    const candidate = match?.[1]?.trim();
    if (candidate && !GENERIC_CROSS_DOMAIN_STOP.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

function buildDomainCreatePrompt(domain: EntityDomain, modifier: string, body: string): string {
  const modPart = modifier ? `${modifier} ` : "";
  const bodyPart = body ? ` ${body}` : "";
  return `Create a ${modPart}${domain}${bodyPart}`.trim();
}

function executeDomainDelegate(
  domain: EntityDomain,
  prompt: string,
  store: DemoStore,
  context: ConversationContext,
  now: Date,
): AgentResponse {
  switch (domain) {
    case "task":
      return runTaskDelegate(prompt, store, context, now);
    case "note":
      return runNoteDelegate(prompt, store, context, now);
    case "goal":
      return runGoalDelegate(prompt, store, context, now);
  }
}

function crossDomainCreateToolName(domain: EntityDomain): string {
  switch (domain) {
    case "task":
      return "create_other_task";
    case "note":
      return "create_other_note";
    case "goal":
      return "create_other_goal";
  }
}

/**
 * Execute compound multi-domain creation attributed to the primary specialist agent
 * (`TaskAgent`, `NoteAgent`, or `GoalAgent`) using its core create tool plus its
 * scoped cross-domain `create_other_*` helper.
 */
export function runCompoundCreationDelegate(
  compound: CompoundCreationMatch,
  store: DemoStore,
  context: ConversationContext,
  now: Date = new Date(),
): AgentResponse {
  const primaryAgent: AgentName = domainToAgent(compound.primaryDomain);
  const primaryBody = compound.primaryBody || compound.secondaryBody;
  const secondaryBody = compound.secondaryBody || compound.primaryBody;

  const primaryPrompt = buildDomainCreatePrompt(
    compound.primaryDomain,
    compound.primaryModifier,
    primaryBody,
  );
  const secondaryPrompt = buildDomainCreatePrompt(
    compound.secondaryDomain,
    compound.secondaryModifier,
    secondaryBody,
  );

  const primaryRes = executeDomainDelegate(
    compound.primaryDomain,
    primaryPrompt,
    store,
    context,
    now,
  );
  const secondaryRes = executeDomainDelegate(
    compound.secondaryDomain,
    secondaryPrompt,
    store,
    context,
    now,
  );

  const crossToolName = crossDomainCreateToolName(compound.secondaryDomain);
  const primaryTools: AgentTraceToolCall[] = primaryRes.tools.map((tool) => ({
    ...tool,
    agentName: primaryAgent,
    crossDomain: false,
  }));
  const secondaryTools: AgentTraceToolCall[] = secondaryRes.tools.map((tool) => ({
    ...tool,
    toolName: crossToolName,
    agentName: primaryAgent,
    domain: compound.secondaryDomain,
    access: "write",
    crossDomain: true,
    durationMs: Math.max(tool.durationMs, 24),
  }));

  return {
    agent: primaryAgent,
    markdown: [
      `Created your ${compound.primaryDomain} and ${compound.secondaryDomain}:`,
      "",
      `- ${primaryRes.markdown}`,
      `- ${secondaryRes.markdown}`,
    ].join("\n"),
    cards: [...primaryRes.cards, ...secondaryRes.cards],
    tools: [...primaryTools, ...secondaryTools],
  };
}

export function runCrossDomainDelegate(
  prompt: string,
  store: DemoStore,
  context: ConversationContext,
  now: Date = new Date(),
): AgentResponse {
  // 1. Compound creation fallback if routed directly here
  const compound = parseCompoundCreation(prompt);
  if (compound) {
    return runCompoundCreationDelegate(compound, store, context, now);
  }

  // 2. Greeting / capabilities overview
  if (GREETING_PATTERN.test(prompt)) {
    const taskCount = store.listTasks({ limit: 100 }).total;
    const noteCount = store.listNotes({ limit: 100 }).total;
    const goalCount = store.listGoals({ limit: 100 }).total;

    return {
      agent: "RouterAgent",
      markdown: [
        "Hi! I can help you manage tasks, notes, and goals across your workspace:",
        "",
        `- **Tasks** (${taskCount}) — create, prioritize, update, and triage deadlines`,
        `- **Notes** (${noteCount}) — capture ideas, meeting minutes, and references`,
        `- **Goals** (${goalCount}) — track long-term progress and milestones`,
      ].join("\n"),
      cards: [],
      tools: [],
    };
  }

  // 3. Topic-based cross-domain search (e.g., "related to Sweden", "related to 'engineering'")
  const topic = extractCrossDomainTopic(prompt);
  if (topic && /\b(?:related\s+to|search|find|everything|tasks?\s+and\s+notes?)\b/i.test(prompt)) {
    const terms = expandSearchTerms(topic);
    const matchingTasks = store
      .listTasks({ limit: 100 })
      .data.filter((t) => matchesAnyTerm([t.title, t.description, ...t.tags], terms));
    const matchingNotes = store
      .listNotes({ limit: 100 })
      .data.filter((n) => matchesAnyTerm([n.title, n.content, n.category, ...n.tags], terms));
    const matchingGoals = store
      .listGoals({ limit: 100 })
      .data.filter((g) =>
        matchesAnyTerm(
          [g.title, g.description, g.category, ...g.milestones.map((m) => m.title)],
          terms,
        ),
      );

    const searchTools: AgentTraceToolCall[] = [
      createToolCall({
        toolName: "search_tasks",
        agentName: "RouterAgent",
        domain: "task",
        access: "read",
        crossDomain: true,
        argsSummary: `query="${topic}"`,
        resultSummary: `${matchingTasks.length} ${matchingTasks.length === 1 ? "task" : "tasks"}`,
        durationMs: 18,
      }),
      createToolCall({
        toolName: "search_notes",
        agentName: "RouterAgent",
        domain: "note",
        access: "read",
        crossDomain: true,
        argsSummary: `query="${topic}"`,
        resultSummary: `${matchingNotes.length} ${matchingNotes.length === 1 ? "note" : "notes"}`,
        durationMs: 16,
      }),
      createToolCall({
        toolName: "search_goals",
        agentName: "RouterAgent",
        domain: "goal",
        access: "read",
        crossDomain: true,
        argsSummary: `query="${topic}"`,
        resultSummary: `${matchingGoals.length} ${matchingGoals.length === 1 ? "goal" : "goals"}`,
        durationMs: 17,
      }),
    ];

    const totalMatches = matchingTasks.length + matchingNotes.length + matchingGoals.length;
    if (totalMatches === 0) {
      return {
        agent: "RouterAgent",
        markdown: `I searched across all tasks, notes, and goals and found nothing related to **"${topic}"**.`,
        cards: [],
        tools: searchTools,
      };
    }

    const sections: string[] = [
      `Found **${totalMatches} items** related to **"${topic}"** across your workspace:`,
    ];
    const cards: EntityCard[] = [];

    if (matchingTasks.length > 0) {
      sections.push(
        "",
        `## Tasks (${matchingTasks.length})`,
        ...matchingTasks.map(
          (t) =>
            `- **${t.title}** — ${t.status.replace("_", " ")}${t.dueDate && t.status !== "completed" ? `, ${formatShortDueDate(t.dueDate, now)}` : ""}`,
        ),
      );
      cards.push(...matchingTasks.map((data): EntityCard => ({ type: "task", data })));
    }

    if (matchingNotes.length > 0) {
      sections.push(
        "",
        `## Notes (${matchingNotes.length})`,
        ...matchingNotes.map((n) => `- **${n.title}** — ${n.category}`),
      );
      cards.push(...matchingNotes.map((data): EntityCard => ({ type: "note", data })));
    }

    if (matchingGoals.length > 0) {
      sections.push(
        "",
        `## Goals (${matchingGoals.length})`,
        ...matchingGoals.map((g) => {
          const done = g.milestones.filter((m) => m.completed).length;
          return `- **${g.title}** — ${done}/${g.milestones.length} milestones complete`;
        }),
      );
      cards.push(...matchingGoals.map((data): EntityCard => ({ type: "goal", data })));
    }

    return {
      agent: "RouterAgent",
      markdown: sections.join("\n"),
      cards,
      tools: searchTools,
    };
  }

  // 4. Weekly review ("what I completed, what's still pending, and how my goals are tracking")
  if (/\bweekly\s+review\b/i.test(prompt)) {
    const allTasks = store.listTasks({ limit: 100 }).data;
    const completed = allTasks.filter((t) => t.status === "completed");
    const inProgress = allTasks.filter((t) => t.status === "in_progress");
    const pending = allTasks.filter((t) => t.status === "pending");
    const activeGoals = store.listGoals({ status: "active", limit: 100 }).data;

    const goalLines = activeGoals.map((g) => {
      const done = g.milestones.filter((m) => m.completed).length;
      const pct = g.milestones.length > 0 ? Math.round((done / g.milestones.length) * 100) : 0;
      return `- **${g.title}** — ${done}/${g.milestones.length} milestones (**${pct}%**)`;
    });

    const cards: EntityCard[] = [
      ...inProgress.slice(0, 3).map((data): EntityCard => ({ type: "task", data })),
      ...activeGoals.slice(0, 2).map((data): EntityCard => ({ type: "goal", data })),
    ];

    return {
      agent: "RouterAgent",
      markdown: [
        "Here is your **Weekly Review**:",
        "",
        `## Completed (${completed.length})`,
        ...(completed.length > 0
          ? completed.map((t) => `- ~~${t.title}~~`)
          : ["- *No tasks completed yet*"]),
        "",
        `## Still Open (${inProgress.length + pending.length})`,
        ...inProgress.map(
          (t) => `- **${t.title}** *(in progress — ${formatShortDueDate(t.dueDate, now)})*`,
        ),
        ...pending
          .slice(0, 4)
          .map((t) => `- **${t.title}** *(pending — ${formatShortDueDate(t.dueDate, now)})*`),
        "",
        `## Active Goals (${activeGoals.length})`,
        ...(goalLines.length > 0 ? goalLines : ["- *No active goals*"]),
      ].join("\n"),
      cards,
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "RouterAgent",
          domain: "task",
          access: "read",
          crossDomain: true,
          argsSummary: "all tasks",
          resultSummary: `${completed.length} completed, ${inProgress.length + pending.length} open`,
          durationMs: 19,
        }),
        createToolCall({
          toolName: "list_goals",
          agentName: "RouterAgent",
          domain: "goal",
          access: "read",
          crossDomain: true,
          argsSummary: "status=active",
          resultSummary: `${activeGoals.length} active goals`,
          durationMs: 17,
        }),
      ],
    };
  }

  // 5. Weekly plan / multi-domain summary (default cross-domain overview)
  const allTasks = store.listTasks({ limit: 100, sortBy: "dueDate", sortOrder: "asc" }).data;
  const overdue = allTasks.filter((t) => isTaskOverdue(t.dueDate, t.status, now));
  const upcoming = allTasks
    .filter((t) => t.status !== "completed" && !isTaskOverdue(t.dueDate, t.status, now))
    .slice(0, 5);
  const recentNotes = store.listNotes({ limit: 3, sortBy: "updatedAt", sortOrder: "desc" }).data;
  const activeGoals = store.listGoals({ status: "active", limit: 100 }).data;

  const cards: EntityCard[] = [
    ...overdue.map((data): EntityCard => ({ type: "task", data })),
    ...upcoming.slice(0, 2).map((data): EntityCard => ({ type: "task", data })),
    ...recentNotes.slice(0, 2).map((data): EntityCard => ({ type: "note", data })),
    ...activeGoals.slice(0, 2).map((data): EntityCard => ({ type: "goal", data })),
  ];

  return {
    agent: "RouterAgent",
    markdown: [
      "Here is your **cross-domain workspace summary**:",
      "",
      `## Overdue Tasks (${overdue.length})`,
      ...(overdue.length > 0
        ? overdue.map((t) => `- **${t.title}** — *${formatShortDueDate(t.dueDate, now)}*`)
        : ["- None! You're caught up on past deadlines."]),
      "",
      `## Upcoming Priorities (${upcoming.length})`,
      ...upcoming.map(
        (t) => `- **${t.title}** *(${t.priority})* — ${formatShortDueDate(t.dueDate, now)}`,
      ),
      "",
      `## Recent Notes (${recentNotes.length})`,
      ...recentNotes.map((n) => `- **${n.title}** *(${n.category})*`),
      "",
      `## Active Goals (${activeGoals.length})`,
      ...activeGoals.map((g) => {
        const done = g.milestones.filter((m) => m.completed).length;
        const pct = g.milestones.length > 0 ? Math.round((done / g.milestones.length) * 100) : 0;
        return `- **${g.title}** — ${done}/${g.milestones.length} milestones (**${pct}%**)`;
      }),
    ].join("\n"),
    cards,
    tools: [
      createToolCall({
        toolName: "list_tasks",
        agentName: "RouterAgent",
        domain: "task",
        access: "read",
        crossDomain: true,
        argsSummary: "all tasks, sortBy=dueDate",
        resultSummary: `${overdue.length} overdue, ${upcoming.length} upcoming`,
        durationMs: 20,
      }),
      createToolCall({
        toolName: "list_notes",
        agentName: "RouterAgent",
        domain: "note",
        access: "read",
        crossDomain: true,
        argsSummary: "limit=3, sortBy=updatedAt",
        resultSummary: `${recentNotes.length} recent notes`,
        durationMs: 16,
      }),
      createToolCall({
        toolName: "list_goals",
        agentName: "RouterAgent",
        domain: "goal",
        access: "read",
        crossDomain: true,
        argsSummary: "status=active",
        resultSummary: `${activeGoals.length} active goals`,
        durationMs: 18,
      }),
    ],
  };
}
