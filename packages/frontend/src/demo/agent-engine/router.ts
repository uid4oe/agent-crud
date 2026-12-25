import { extractRoutingInfo, parseMessageContent } from "../../lib/message-parser";
import type { DemoStore } from "../demo-store";
import type { DemoMessage } from "../seed-data";
import {
  extractQuotedStrings,
  GREETING_PATTERN,
  parseCompoundCreation,
  stripNegatedClause,
  TAG_DIRECTORY_PATTERN,
} from "./parsers";
import {
  type AgentName,
  type ConversationContext,
  domainToAgent,
  type EntityDomain,
  type RouteDecision,
  type RouteReason,
} from "./types";

const ORDINAL_MILESTONE =
  "the\\s+(?:first|second|third|fourth|fifth|last|\\d+(?:st|nd|rd|th))\\s+milestone";

const FOLLOW_UP_PATTERN = new RegExp(
  [
    `\\b(?:mark|complete|toggle)\\s+(?:it|that|this|${ORDINAL_MILESTONE})\\b`,
    "\\b(?:make|set|change|update|edit|delete|remove|rename|move|reschedule|tag|finish|abandon|reopen)\\s+(?:it|that|this|its)\\b",
    "\\bcheck\\s+(?:it|that|this)\\s+off\\b",
    "\\b(?:add|append)\\s+.+?\\s+to\\s+(?:it|that|this)\\b",
  ].join("|"),
  "i",
);

const SHORT_TERM_DEADLINE_PATTERN =
  /\b(?:today|tonight|tomorrow|this\s+week|this\s+morning|this\s+afternoon|this\s+evening|before\s+noon|by\s+noon|by\s+eod|end\s+of\s+(?:the\s+)?(?:day|week)|(?:by|before|on|due)\s+(?:next\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|in\s+[1-7]\s+days?)\b/i;

const LONG_TERM_GOAL_CUE_PATTERN =
  /\b(?:marathon|this\s+year|next\s+year|this\s+quarter|every\s+(?:day|morning|evening|night|week)|daily|weekly|for\s+\d+\s+(?:days|weeks|months)|with\s+milestones?|habit|lose\s+\d+|read\s+\d+\s+books|learn\s+\p{L}+)\b/iu;

const ERRAND_GOAL_PATTERN =
  /\bmy\s+goal\s+(?:today\s+|right\s+now\s+|for\s+today\s+)?is\s+to\s+(?:buy|send|email|call|pay|book|fix|clean|submit|reply|pick\s+up|order|ship|schedule|renew|cancel|finish|review|write|update|deploy|merge|check|file|draft|prepare|refactor|debug|test|ping|return|drop\s+off|wrap\s+up)\b/i;

const COLLOQUIAL_MY_GOAL_PATTERN =
  /\bmy\s+goal\s+(?:today\s+|right\s+now\s+|for\s+today\s+)?is\s+to\b/i;

const ASPIRATIONAL_GOAL_PREFIX =
  /\b(?:i\s+want\s+to|i(?:['\u2019]d|\s+would)\s+like\s+to|i\s+hope\s+to|i\s+plan\s+to|i\s+aim\s+to|i\s+aspire\s+to|i['\u2019]m\s+trying\s+to)\s+/i;

const ASPIRATIONAL_TOPIC_PATTERN =
  /\b(?:run\s+a\s+(?:half\s+)?marathon|marathon|learn\s+\p{L}+|meditate|exercise|work\s+out|lose\s+weight|read\s+\d+\s+books|cook\s+|sleep\s+|save\s+\$?\d+|launch\s+|write\s+a\s+book|speak\s+\p{L}+|play\s+(?:the\s+)?\p{L}+|build\s+a\s+habit|improve\s+my\s+|get\s+better\s+at|master\s+)\b/iu;

const NOTE_IDIOM_PATTERN =
  /\b(?:note\s+to\s+self|take\s+a\s+note|jot\s+down|write\s+down|remember\s+that|save\s+(?:a|an)\s+(?:\w+\s+)?note|make\s+a\s+note|create\s+(?:a|an)\s+(?:\w+\s+)?note)\b/i;

const CROSS_DOMAIN_SEARCH_PATTERNS: RegExp[] = [
  /\b(?:across|everything\s+related\s+to|search\s+everything|find\s+everything)\b/i,
  /\bwhat\s+(?:tasks?\s+and\s+notes?|notes?\s+and\s+tasks?|tasks?\s+and\s+goals?|notes?\s+and\s+goals?)\b/i,
];

const CROSS_DOMAIN_OVERVIEW_PATTERNS: RegExp[] = [
  /\b(?:plan\s+my\s+week|weekly\s+review|weekly\s+summary|daily\s+briefing|workspace\s+summary|workspace\s+snapshot)\b/i,
  /\ball\s+together\b/i,
  /\btasks?\s+and\s+notes?\b|\bnotes?\s+and\s+tasks?\b|\btasks?,?\s+notes?,?\s+and\s+goals?\b|\btasks?\s+and\s+goals?\b|\bnotes?\s+and\s+goals?\b/i,
];

export function extractConversationContext(history: DemoMessage[]): ConversationContext {
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (msg.role !== "model") continue;

    const rawAgent = extractRoutingInfo(msg.content);
    const lastAgent: AgentName | null =
      rawAgent === "TaskAgent" ||
      rawAgent === "NoteAgent" ||
      rawAgent === "GoalAgent" ||
      rawAgent === "RouterAgent"
        ? rawAgent
        : null;

    const segments = parseMessageContent(msg.content);
    const taskCards = segments.filter((s) => s.type === "task-card");
    const noteCards = segments.filter((s) => s.type === "note-card");
    const goalCards = segments.filter((s) => s.type === "goal-card");

    // When a specialist agent responded, bind only if it returned a single primary entity
    // (covers single CRUD and compound cross-domain creation while avoiding multi-item list queries).
    if (lastAgent === "TaskAgent") {
      if (taskCards.length === 1) {
        return {
          lastAgent,
          lastEntityType: "task",
          lastEntityId: taskCards[0].data.id,
          lastEntityTitle: taskCards[0].data.title,
        };
      }
      return { lastAgent, lastEntityType: null, lastEntityId: null, lastEntityTitle: null };
    }

    if (lastAgent === "NoteAgent") {
      if (noteCards.length === 1) {
        return {
          lastAgent,
          lastEntityType: "note",
          lastEntityId: noteCards[0].data.id,
          lastEntityTitle: noteCards[0].data.title,
        };
      }
      return { lastAgent, lastEntityType: null, lastEntityId: null, lastEntityTitle: null };
    }

    if (lastAgent === "GoalAgent") {
      if (goalCards.length === 1) {
        return {
          lastAgent,
          lastEntityType: "goal",
          lastEntityId: goalCards[0].data.id,
          lastEntityTitle: goalCards[0].data.title,
        };
      }
      return { lastAgent, lastEntityType: null, lastEntityId: null, lastEntityTitle: null };
    }

    // RouterAgent (or untagged): bind only when exactly one entity card was referenced
    const totalCards = taskCards.length + noteCards.length + goalCards.length;
    if (totalCards === 1) {
      if (taskCards.length === 1) {
        return {
          lastAgent: lastAgent ?? "TaskAgent",
          lastEntityType: "task",
          lastEntityId: taskCards[0].data.id,
          lastEntityTitle: taskCards[0].data.title,
        };
      }
      if (noteCards.length === 1) {
        return {
          lastAgent: lastAgent ?? "NoteAgent",
          lastEntityType: "note",
          lastEntityId: noteCards[0].data.id,
          lastEntityTitle: noteCards[0].data.title,
        };
      }
      return {
        lastAgent: lastAgent ?? "GoalAgent",
        lastEntityType: "goal",
        lastEntityId: goalCards[0].data.id,
        lastEntityTitle: goalCards[0].data.title,
      };
    }

    if (lastAgent) {
      return {
        lastAgent,
        lastEntityType: null,
        lastEntityId: null,
        lastEntityTitle: null,
      };
    }
  }

  return {
    lastAgent: null,
    lastEntityType: null,
    lastEntityId: null,
    lastEntityTitle: null,
  };
}

/**
 * Inspect existing store entities (quoted or unquoted titles and milestones) when a prompt
 * references an existing item without explicitly naming its domain.
 */
function inferAgentFromStoreLookup(prompt: string, store: DemoStore): AgentName | null {
  const allGoals = store.listGoals({ limit: 100 }).data;
  const allTasks = store.listTasks({ limit: 100 }).data;
  const allNotes = store.listNotes({ limit: 100 }).data;

  const quoted = extractQuotedStrings(prompt);
  if (quoted.length > 0) {
    const first = quoted[0].toLowerCase();

    for (const goal of allGoals) {
      if (goal.title.toLowerCase().includes(first)) {
        return "GoalAgent";
      }
      if (goal.milestones.some((m) => m.title.toLowerCase().includes(first))) {
        return "GoalAgent";
      }
    }

    if (allTasks.some((t) => t.title.toLowerCase().includes(first))) {
      return "TaskAgent";
    }

    if (allNotes.some((n) => n.title.toLowerCase().includes(first))) {
      return "NoteAgent";
    }
  }

  // Unquoted lookup: pick the longest matching entity or milestone title contained in prompt
  const lower = prompt.toLowerCase();
  let bestMatch: { agent: AgentName; length: number } | null = null;

  const consider = (title: string, agent: AgentName) => {
    const normalized = title.trim().toLowerCase();
    if (normalized.length < 4) return;
    if (lower.includes(normalized) && (!bestMatch || normalized.length > bestMatch.length)) {
      bestMatch = { agent, length: normalized.length };
    }
  };

  for (const goal of allGoals) {
    consider(goal.title, "GoalAgent");
    for (const milestone of goal.milestones) {
      consider(milestone.title, "GoalAgent");
    }
  }

  for (const task of allTasks) {
    consider(task.title, "TaskAgent");
  }

  for (const note of allNotes) {
    consider(note.title, "NoteAgent");
  }

  return bestMatch ? (bestMatch as { agent: AgentName; length: number }).agent : null;
}

function isAspirationalGoalPrompt(cleaned: string): boolean {
  if (!ASPIRATIONAL_GOAL_PREFIX.test(cleaned)) return false;
  if (/\b(?:tasks?|to-?dos?|notes?)\b/i.test(cleaned)) return false;
  if (/\b(?:delete|remove|list|show|search|find|stats|statistics)\b/i.test(cleaned)) return false;
  if (SHORT_TERM_DEADLINE_PATTERN.test(cleaned) && !LONG_TERM_GOAL_CUE_PATTERN.test(cleaned)) {
    return false;
  }
  return LONG_TERM_GOAL_CUE_PATTERN.test(cleaned) || ASPIRATIONAL_TOPIC_PATTERN.test(cleaned);
}

function buildCompoundReason(primary: EntityDomain, secondary: EntityDomain): RouteReason {
  return `compound-${primary}-${secondary}` as RouteReason;
}

export function formatRouteRationale(
  decision: RouteDecision,
  context: ConversationContext,
): string {
  switch (decision.reason) {
    case "standalone-negation":
      return "Standalone negation recognized; no workspace changes made";
    case "greeting":
      return "Greeting handled directly by RouterAgent with workspace capabilities overview";
    case "cross-domain-search":
      return "Cross-domain search coordinated across tasks, notes, and goals → RouterAgent";
    case "cross-domain-overview":
      return "Multi-domain overview aggregated across tasks, notes, and goals → RouterAgent";
    case "compound-task-note":
      return "Multi-domain request delegated to TaskAgent with cross-domain create_other_note";
    case "compound-task-goal":
      return "Multi-domain request delegated to TaskAgent with cross-domain create_other_goal";
    case "compound-note-task":
      return "Multi-domain request delegated to NoteAgent with cross-domain create_other_task";
    case "compound-note-goal":
      return "Multi-domain request delegated to NoteAgent with cross-domain create_other_goal";
    case "compound-goal-task":
      return "Multi-domain request delegated to GoalAgent with cross-domain create_other_task";
    case "compound-goal-note":
      return "Multi-domain request delegated to GoalAgent with cross-domain create_other_note";
    case "milestone-keyword":
      return "Milestone action routed to GoalAgent";
    case "follow-up-context":
      return `Conversational follow-up resolved against active ${context.lastEntityType ?? "workspace"} → ${decision.agent}`;
    case "note-tags-query":
      return "Tag directory query routed to NoteAgent";
    case "note-idiom":
      return "Idiom classified as quick note capture → NoteAgent";
    case "colloquial-goal-errand":
      return "Colloquial errand phrasing classified as a single task → TaskAgent";
    case "colloquial-goal-deadline":
      return "Colloquial deadline phrasing classified as a single task → TaskAgent";
    case "aspirational-goal":
      return "Long-term aspiration classified as a milestone-tracked goal → GoalAgent";
    case "negation-task":
      return "Negation stripped; routed to requested TaskAgent";
    case "negation-note":
      return "Negation stripped; routed to requested NoteAgent";
    case "negation-goal":
      return "Negation stripped; routed to requested GoalAgent";
    case "task-score":
      return "Task domain intent routed to TaskAgent";
    case "note-score":
      return "Note domain intent routed to NoteAgent";
    case "goal-score":
      return "Goal domain intent routed to GoalAgent";
    case "store-entity-match":
      return `Matched existing workspace item → ${decision.agent}`;
    case "broad-search":
      return "Workspace-wide query coordinated across all domains → RouterAgent";
    case "action-default":
      return "Actionable request routed to TaskAgent";
    case "fallback-help":
      return "General request handled by RouterAgent";
  }
}

export function routePrompt(
  rawPrompt: string,
  history: DemoMessage[],
  store: DemoStore,
): RouteDecision {
  const { cleaned, hadNegation, negatedDomains, isStandaloneNegation } =
    stripNegatedClause(rawPrompt);
  const context = extractConversationContext(history);

  // 0. Standalone negation without an affirmative alternative -> safe no-op
  if (isStandaloneNegation) {
    return {
      agent: "RouterAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "standalone-negation",
      hadNegation: true,
    };
  }

  // 1. Direct greetings & help
  if (GREETING_PATTERN.test(cleaned)) {
    return {
      agent: "RouterAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "greeting",
      hadNegation,
    };
  }

  // 2. Compound multi-domain creation -> primary specialist with cross-domain helper
  const compound = parseCompoundCreation(cleaned);
  if (compound) {
    return {
      agent: domainToAgent(compound.primaryDomain),
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: true,
      reason: buildCompoundReason(compound.primaryDomain, compound.secondaryDomain),
      hadNegation,
      compound,
    };
  }

  // 3. Cross-domain read / search / overview prompts -> RouterAgent
  if (CROSS_DOMAIN_SEARCH_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return {
      agent: "RouterAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: true,
      reason: "cross-domain-search",
      hadNegation,
    };
  }

  if (CROSS_DOMAIN_OVERVIEW_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return {
      agent: "RouterAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: true,
      reason: "cross-domain-overview",
      hadNegation,
    };
  }

  // 4. Milestone-specific actions always go to GoalAgent
  if (/\bmilestones?\b/i.test(cleaned)) {
    return {
      agent: "GoalAgent",
      cleanedPrompt: cleaned,
      isFollowUp: FOLLOW_UP_PATTERN.test(cleaned),
      isCrossDomain: false,
      reason: "milestone-keyword",
      hadNegation,
    };
  }

  // 5. Contextual follow-ups ("mark it done", "make it high priority", "rename it", "delete that")
  // Also supports follow-ups after RouterAgent when a single active entity was referenced.
  if (FOLLOW_UP_PATTERN.test(cleaned)) {
    if (context.lastEntityType && context.lastEntityId) {
      return {
        agent: domainToAgent(context.lastEntityType),
        cleanedPrompt: cleaned,
        isFollowUp: true,
        isCrossDomain: false,
        reason: "follow-up-context",
        hadNegation,
      };
    }
    if (context.lastAgent && context.lastAgent !== "RouterAgent") {
      return {
        agent: context.lastAgent,
        cleanedPrompt: cleaned,
        isFollowUp: true,
        isCrossDomain: false,
        reason: "follow-up-context",
        hadNegation,
      };
    }
  }

  // 6. Tag directory query ("List all my tags", "What tags do I have?") -> NoteAgent
  if (TAG_DIRECTORY_PATTERN.test(cleaned) && !/\btasks?\b/i.test(cleaned)) {
    return {
      agent: "NoteAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "note-tags-query",
      hadNegation,
    };
  }

  // 7. Idiomatic disambiguation
  if (NOTE_IDIOM_PATTERN.test(cleaned) && !negatedDomains.includes("note")) {
    return {
      agent: "NoteAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: hadNegation ? "negation-note" : "note-idiom",
      hadNegation,
    };
  }

  if (COLLOQUIAL_MY_GOAL_PATTERN.test(cleaned) && !LONG_TERM_GOAL_CUE_PATTERN.test(cleaned)) {
    if (SHORT_TERM_DEADLINE_PATTERN.test(cleaned)) {
      return {
        agent: "TaskAgent",
        cleanedPrompt: cleaned,
        isFollowUp: false,
        isCrossDomain: false,
        reason: "colloquial-goal-deadline",
        hadNegation,
      };
    }
    if (ERRAND_GOAL_PATTERN.test(cleaned)) {
      return {
        agent: "TaskAgent",
        cleanedPrompt: cleaned,
        isFollowUp: false,
        isCrossDomain: false,
        reason: "colloquial-goal-errand",
        hadNegation,
      };
    }
  }

  if (isAspirationalGoalPrompt(cleaned) && !negatedDomains.includes("goal")) {
    return {
      agent: "GoalAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "aspirational-goal",
      hadNegation,
    };
  }

  // 8. Explicit domain scoring (negated domains are zeroed so they never win ties)
  let taskScore = 0;
  let noteScore = 0;
  let goalScore = 0;

  if (/\b(?:tasks?|to-?dos?)\b/i.test(cleaned)) taskScore += 4;
  if (
    /\b(?:overdue|due\s+date|deadline|high[\s-]priority|low[\s-]priority|incomplete|in[\s-]progress|pending)\b/i.test(
      cleaned,
    )
  ) {
    taskScore += 3;
  }
  if (
    /\b(?:remind\s+me\s+to|reschedule|mark\s+.+\s+(?:as\s+)?(?:done|completed?))\b/i.test(cleaned)
  ) {
    taskScore += 2;
  }

  if (/\bnotes?\b/i.test(cleaned)) noteScore += 4;
  if (
    /\b(?:meeting\s+note|reference\s+note|idea\s+note|packing\s+list|cheat\s*sheet|reflection|snippet|journal)\b/i.test(
      cleaned,
    )
  ) {
    noteScore += 4;
  }

  if (/\bgoals?\b/i.test(cleaned)) goalScore += 4;
  if (
    /\b(?:progress|habit|fitness|nutrition|mindfulness|target\s+date|streak|marathon|pushups?)\b/i.test(
      cleaned,
    )
  ) {
    goalScore += 3;
  }

  if (negatedDomains.includes("task")) taskScore = 0;
  if (negatedDomains.includes("note")) noteScore = 0;
  if (negatedDomains.includes("goal")) goalScore = 0;

  if (goalScore > taskScore && goalScore > noteScore) {
    return {
      agent: "GoalAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: hadNegation ? "negation-goal" : "goal-score",
      hadNegation,
    };
  }

  if (noteScore > taskScore && noteScore > goalScore) {
    return {
      agent: "NoteAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: hadNegation ? "negation-note" : "note-score",
      hadNegation,
    };
  }

  if (taskScore > noteScore && taskScore > goalScore) {
    return {
      agent: "TaskAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: hadNegation ? "negation-task" : "task-score",
      hadNegation,
    };
  }

  // 9. Store lookup by quoted or unquoted entity/milestone title
  const matchedFromStore = inferAgentFromStoreLookup(cleaned, store);
  if (matchedFromStore) {
    return {
      agent: matchedFromStore,
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "store-entity-match",
      hadNegation,
    };
  }

  // 10. Broad search or overview -> cross-domain RouterAgent
  if (/\b(?:search|find|summary|summarize|overview|status|what\s+do\s+i\s+have)\b/i.test(cleaned)) {
    return {
      agent: "RouterAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: true,
      reason: "broad-search",
      hadNegation,
    };
  }

  // 11. Actionable fallback -> TaskAgent
  if (/\b(?:create|add|new|buy|book|fix|send|prepare|update|finish|complete)\b/i.test(cleaned)) {
    return {
      agent: "TaskAgent",
      cleanedPrompt: cleaned,
      isFollowUp: false,
      isCrossDomain: false,
      reason: "action-default",
      hadNegation,
    };
  }

  return {
    agent: "RouterAgent",
    cleanedPrompt: cleaned,
    isFollowUp: false,
    isCrossDomain: false,
    reason: "fallback-help",
    hadNegation,
  };
}
