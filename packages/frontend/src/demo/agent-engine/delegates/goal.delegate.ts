import type { Goal, GoalCategory, GoalStatus } from "../../../types";
import type { DemoStore } from "../../demo-store";
import {
  capitalizeFirst,
  cleanExtractedTitle,
  expandSearchTerms,
  extractDescriptionUpdate,
  extractGoalCategory,
  extractGoalStatus,
  extractMilestones,
  extractNaturalDate,
  extractOrdinalIndex,
  extractQuotedStrings,
  extractRenameTarget,
  findBestEntityMatch,
  hasNegatedDestructiveVerb,
  isPronounFollowUpAdd,
  matchesAnyTerm,
  stripQuotedStrings,
} from "../parsers";
import { type AgentResponse, type ConversationContext, createToolCall } from "../types";

const LEADING_GOAL_READ_INTENT =
  /^\s*(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:show|list|search|find|what|which|progress)\b/i;

const GOAL_CREATE_MODIFIER =
  "(?:(?:new|fitness|nutrition|mindfulness|sleep|personal|daily|weekly)\\s+)*";

const EXPLICIT_GOAL_CREATE_PATTERN = new RegExp(
  `\\b(?:create|add|new|start|set|track)\\s+(?:(?:a|an)\\s+)?${GOAL_CREATE_MODIFIER}goal\\b`,
  "i",
);

const LEADING_ARTICLE_GOAL_PATTERN = new RegExp(
  `^\\s*(?:just\\s+)?(?:a|an)\\s+${GOAL_CREATE_MODIFIER}goal\\b`,
  "i",
);

function extractExplicitGoalCategoryFilter(prompt: string): GoalCategory | undefined {
  if (/\bfitness\b/i.test(prompt)) return "fitness";
  if (/\bnutrition\b/i.test(prompt)) return "nutrition";
  if (/\bmindfulness\b/i.test(prompt)) return "mindfulness";
  if (/\bsleep\b/i.test(prompt)) return "sleep";
  if (/\bother\s+(?:category\s+)?goals?\b|\bcategory\s*(?:=|:|is)?\s*other\b/i.test(prompt)) {
    return "other";
  }
  return undefined;
}

const ASPIRATIONAL_PREFIX_PATTERN =
  /^\s*(?:i\s+want\s+to|i(?:['\u2019]d|\s+would)\s+like\s+to|i\s+hope\s+to|i\s+plan\s+to|i\s+aim\s+to|i\s+aspire\s+to|i['\u2019]m\s+trying\s+to)\s+(.+)$/i;

function getGoalProgress(goal: Goal): { completed: number; total: number; percentage: number } {
  const total = goal.milestones.length;
  if (total === 0) return { completed: 0, total: 0, percentage: 0 };
  const completed = goal.milestones.filter((m) => m.completed).length;
  return {
    completed,
    total,
    percentage: Math.round((completed / total) * 100),
  };
}

function extractGoalTitle(prompt: string, stripDates = true): string {
  const quoted = extractQuotedStrings(prompt);
  if (quoted.length > 0) {
    return quoted[0];
  }

  const patterns = [
    /(?:called|titled|named)\s+(.+)$/i,
    /\bgoal\s*(?::|\s+(?:to|about|for))\s+(.+)$/i,
    /\bmy\s+goal\s+is\s+to\s+(.+)$/i,
    ASPIRATIONAL_PREFIX_PATTERN,
    /(?:create|add|new|set|start|track)\s+(?:a\s+|an\s+)?(?:(?:fitness|nutrition|mindfulness|sleep)\s+)?goal\s*(?::\s*|\s+(?:for|of|about|to)\s+|\s+)(.+)$/i,
    /^\s*(?:just\s+)?(?:a|an)\s+(?:(?:fitness|nutrition|mindfulness|sleep)\s+)?goal(?:\s*:\s*|\s+(?:to|for|about)\s+|\s+)(.+)$/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(prompt);
    if (match?.[1]) {
      const cleaned = cleanExtractedTitle(match[1], { stripDates });
      if (cleaned) return capitalizeFirst(cleaned);
    }
  }

  return "New Goal";
}

function generateSmartMilestones(title: string, category: GoalCategory): string[] {
  const lower = title.toLowerCase();

  if (/\b(?:half\s+marathon|marathon|21k|run)\b/.test(lower)) {
    return [
      "Run 5K without stopping",
      "Run 10K under 60 minutes",
      "Complete a 15K training run",
      "Finish race day strong",
    ];
  }

  if (/\b(?:learn|speak)\s+\p{L}+/iu.test(lower)) {
    return [
      "Master core vocabulary and pronunciation",
      "Complete beginner grammar fundamentals",
      "Hold a 10-minute conversation",
      "Read a short chapter without a dictionary",
    ];
  }

  if (category === "mindfulness" || /\b(?:meditat|mindful|journal|breath)\b/.test(lower)) {
    return [
      "Complete first 7-day morning streak",
      "Reach a 14-day consistent streak",
      "Maintain daily practice for 30 days",
    ];
  }

  if (/\b(?:books?|read)\b/.test(lower)) {
    return [
      "Build reading list and daily reading window",
      "Finish first 25% of reading target",
      "Reach halfway checkpoint with notes",
      "Complete full reading goal",
    ];
  }

  if (category === "nutrition") {
    return [
      "Plan weekly menu and staple groceries",
      "Prepare 10 balanced homemade meals",
      "Sustain healthy meal routine for 30 days",
    ];
  }

  if (category === "sleep") {
    return [
      "Set a consistent bedtime and wake alarm",
      "Keep screens off 30 minutes before bed for 1 week",
      "Maintain target sleep schedule for 3 weeks",
    ];
  }

  if (category === "fitness") {
    return [
      "Complete first 2 weeks of consistent training",
      "Hit midpoint strength or endurance benchmark",
      "Reach target fitness milestone",
    ];
  }

  return [
    "Define weekly plan and schedule",
    "Complete first 2-week consistency streak",
    "Reach midpoint milestone review",
    "Achieve target goal outcome",
  ];
}

function formatGoalDetail(goal: Goal): string {
  const { completed, total, percentage } = getGoalProgress(goal);
  const sorted = [...goal.milestones].sort((a, b) => a.sortOrder - b.sortOrder);
  const header = `## ${goal.title} — **${percentage}%** (${completed}/${total} milestones)`;
  if (sorted.length === 0) {
    return `${header}\n- *No milestones added yet*`;
  }
  const rows = sorted.map((m) => `- [${m.completed ? "x" : " "}] ${m.title}`);
  return [header, ...rows].join("\n");
}

function findMilestoneMatch(
  goals: Goal[],
  prompt: string,
  quoted: string[],
): { goal: Goal; milestoneId: string; milestoneTitle: string; completed: boolean } | null {
  // 1. Quoted milestone title match (prefer exact matches across all goals before partial includes)
  if (quoted.length > 0) {
    const targetQuery = quoted[0].toLowerCase();
    for (const goal of goals) {
      const exact = goal.milestones.find((m) => m.title.toLowerCase() === targetQuery);
      if (exact) {
        return {
          goal,
          milestoneId: exact.id,
          milestoneTitle: exact.title,
          completed: exact.completed,
        };
      }
    }
    for (const goal of goals) {
      const partial = goal.milestones.find((m) => m.title.toLowerCase().includes(targetQuery));
      if (partial) {
        return {
          goal,
          milestoneId: partial.id,
          milestoneTitle: partial.title,
          completed: partial.completed,
        };
      }
    }
  }

  // 2. Unquoted milestone substring match across all goals (prefer longest matching title)
  const lower = prompt.toLowerCase();
  let best: {
    goal: Goal;
    milestoneId: string;
    milestoneTitle: string;
    completed: boolean;
    length: number;
  } | null = null;

  for (const goal of goals) {
    for (const milestone of goal.milestones) {
      const norm = milestone.title.trim().toLowerCase();
      if (norm.length >= 4 && lower.includes(norm)) {
        if (!best || norm.length > best.length) {
          best = {
            goal,
            milestoneId: milestone.id,
            milestoneTitle: milestone.title,
            completed: milestone.completed,
            length: norm.length,
          };
        }
      }
    }
  }

  if (best) {
    return {
      goal: best.goal,
      milestoneId: best.milestoneId,
      milestoneTitle: best.milestoneTitle,
      completed: best.completed,
    };
  }

  return null;
}

function extractAddedMilestoneTitle(prompt: string): string | null {
  const quoted = extractQuotedStrings(prompt);
  const patterns = [
    /\b(?:add|append)\s+(?:a\s+)?milestone\s+(?:called\s+|titled\s+|named\s+)?(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|(.+?))(?:\s+to\s+(?:it|that|this|the\s+goal|.+)|$)/i,
    /\bmilestone\s*:\s*(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|(.+?))(?:\s+to\s+(?:it|that|this)|$)/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(prompt);
    if (match) {
      const unquotedFallback = match[5];
      if (unquotedFallback && /^\s*to\b/i.test(unquotedFallback)) {
        continue;
      }
      const raw = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? unquotedFallback ?? "")
        .trim()
        .replace(/[.!?]+$/, "")
        .trim();
      if (raw && !/^to\s+/i.test(raw)) return capitalizeFirst(raw);
    }
  }

  if (quoted.length > 0) {
    const firstQuote = quoted[0];
    const escaped = firstQuote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const precededByTo = new RegExp(
      `\\bto\\s+(?:the\\s+)?(?:goal\\s+)?["'\u201c\u2018]${escaped}["'\u201d\u2019]`,
      "i",
    ).test(prompt);
    if (!precededByTo) {
      return firstQuote;
    }
  }
  return null;
}

export function runGoalDelegate(
  prompt: string,
  store: DemoStore,
  context: ConversationContext,
  now: Date = new Date(),
): AgentResponse {
  const isLeadingRead = LEADING_GOAL_READ_INTENT.test(prompt);
  const isAspirational = ASPIRATIONAL_PREFIX_PATTERN.test(prompt);
  const isExplicitGoalCreate =
    !isLeadingRead &&
    (isAspirational ||
      EXPLICIT_GOAL_CREATE_PATTERN.test(prompt) ||
      /\bmy\s+goal\s+is\s+to\b/i.test(prompt) ||
      LEADING_ARTICLE_GOAL_PATTERN.test(prompt));

  if (!isExplicitGoalCreate && hasNegatedDestructiveVerb(prompt)) {
    return {
      agent: "GoalAgent",
      markdown: "Understood — no changes were made to your goals.",
      cards: [],
      tools: [],
    };
  }

  // 1. Delete goal
  if (
    !isExplicitGoalCreate &&
    /\b(?:delete|remove|trash)\b/i.test(prompt) &&
    !/\bmilestone\b/i.test(prompt)
  ) {
    const allGoals = store.listGoals({ limit: 100 }).data;
    const quoted = extractQuotedStrings(prompt);
    const target = findBestEntityMatch(allGoals, prompt, quoted[0] ?? null, context, "goal");

    if (!target) {
      return {
        agent: "GoalAgent",
        markdown: "I couldn't find a matching goal to delete. Try quoting the goal title.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_goals",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: `query="${quoted[0] ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching goal found",
            durationMs: 16,
          }),
        ],
      };
    }

    store.deleteGoal(target.id);
    return {
      agent: "GoalAgent",
      markdown: `Deleted goal **${target.title}**.`,
      cards: [],
      tools: [
        createToolCall({
          toolName: "delete_goal",
          agentName: "GoalAgent",
          domain: "goal",
          access: "write",
          argsSummary: `id=${target.id.slice(0, 8)} ("${target.title}")`,
          resultSummary: `Deleted "${target.title}"`,
          durationMs: 24,
        }),
      ],
    };
  }

  // 2. Goal statistics ("Goal stats", "Show goal statistics", "How many goals do I have?")
  if (
    !isExplicitGoalCreate &&
    /\b(?:stat(?:istic)?s?|how\s+many|count|breakdown|metrics?)\b/i.test(prompt)
  ) {
    const allGoals = store.listGoals({ limit: 100 }).data;
    const active = allGoals.filter((g) => g.status === "active").length;
    const completed = allGoals.filter((g) => g.status === "completed").length;
    const abandoned = allGoals.filter((g) => g.status === "abandoned").length;
    const totalMilestones = allGoals.reduce((acc, g) => acc + g.milestones.length, 0);
    const doneMilestones = allGoals.reduce(
      (acc, g) => acc + g.milestones.filter((m) => m.completed).length,
      0,
    );
    const pct = totalMilestones > 0 ? Math.round((doneMilestones / totalMilestones) * 100) : 0;

    return {
      agent: "GoalAgent",
      markdown: [
        `## Goal Statistics (**${allGoals.length} total**)`,
        "",
        `- **Status:** ${active} active · ${completed} completed · ${abandoned} abandoned`,
        `- **Milestones:** ${doneMilestones}/${totalMilestones} completed (**${pct}%**)`,
      ].join("\n"),
      cards: [],
      tools: [
        createToolCall({
          toolName: "get_goal_statistics",
          agentName: "GoalAgent",
          domain: "goal",
          access: "read",
          argsSummary: "workspace goals",
          resultSummary: `${allGoals.length} goals (${active} active, ${pct}% milestones)`,
          durationMs: 18,
        }),
      ],
    };
  }

  // 3. Add milestone to an existing goal
  if (
    !isExplicitGoalCreate &&
    !isLeadingRead &&
    /\b(?:add|append)\s+(?:a\s+)?milestones?\b/i.test(prompt)
  ) {
    const allGoals = store.listGoals({ limit: 100 }).data;
    const addedTitle = extractAddedMilestoneTitle(prompt);
    const quoted = extractQuotedStrings(prompt);
    const goalQuote = quoted.find((q) => q !== addedTitle) ?? null;
    const target = findBestEntityMatch(allGoals, prompt, goalQuote, context, "goal");

    if (!addedTitle) {
      return {
        agent: "GoalAgent",
        markdown:
          'Please include a milestone title to add, for example: Add milestone "Run 20K" to "Run a half marathon".',
        cards: [],
        tools: [],
      };
    }

    if (!target) {
      const missingLabel = goalQuote ? ` matching **"${goalQuote}"**` : "";
      return {
        agent: "GoalAgent",
        markdown: `I couldn't find a goal${missingLabel} to add that milestone to. Check the title or ask me to list your goals.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_goals",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: `query="${goalQuote ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching goal found",
            durationMs: 16,
          }),
        ],
      };
    }

    const updated = store.updateGoal({
      id: target.id,
      milestones: [
        ...target.milestones.map((m) => ({
          id: m.id,
          title: m.title,
          completed: m.completed,
          sortOrder: m.sortOrder,
        })),
        {
          title: addedTitle,
          completed: false,
          sortOrder: target.milestones.length,
        },
      ],
    });

    const progress = getGoalProgress(updated);
    return {
      agent: "GoalAgent",
      markdown: [
        `Added milestone **"${addedTitle}"** to **${updated.title}**.`,
        "",
        `Progress: **${progress.completed}/${progress.total} milestones (${progress.percentage}%)**.`,
      ].join("\n"),
      cards: [{ type: "goal", data: updated }],
      tools: [
        createToolCall({
          toolName: "update_goal",
          agentName: "GoalAgent",
          domain: "goal",
          access: "write",
          argsSummary: `goal="${updated.title}", addMilestone="${addedTitle}"`,
          resultSummary: `${updated.milestones.length} total milestones`,
          durationMs: 26,
        }),
      ],
    };
  }

  // 4. Toggle / complete / check off milestone (quoted, unquoted, or ordinal follow-up)
  const allGoalsForMilestone = store.listGoals({ limit: 100 }).data;
  const quotedForMilestone = extractQuotedStrings(prompt);
  const directMilestoneMatch = findMilestoneMatch(allGoalsForMilestone, prompt, quotedForMilestone);
  const isMilestoneAction =
    !isExplicitGoalCreate &&
    !isLeadingRead &&
    (/\bmilestones?\b/i.test(prompt) || Boolean(directMilestoneMatch)) &&
    /\b(?:mark|complete|check|toggle|finish|done|incomplete|uncheck)\b/i.test(prompt);

  if (isMilestoneAction) {
    const wantIncomplete = /\b(?:incomplete|uncheck|undo|not\s+done|reopen)\b/i.test(prompt);
    const wantComplete =
      !wantIncomplete && /\b(?:complete|completed|done|finish|check)\b/i.test(prompt);

    if (directMilestoneMatch) {
      const { goal, milestoneId, milestoneTitle, completed } = directMilestoneMatch;
      const shouldToggle = wantComplete ? !completed : wantIncomplete ? completed : true;
      const updated = shouldToggle ? store.toggleMilestone(goal.id, milestoneId) : goal;
      const progress = getGoalProgress(updated);
      const resultCompleted =
        updated.milestones.find((m) => m.id === milestoneId)?.completed ?? !completed;
      const statusVerb = resultCompleted ? "complete" : "incomplete";

      return {
        agent: "GoalAgent",
        markdown: `Marked **${milestoneTitle}** ${statusVerb} on **${updated.title}** — ${progress.completed}/${progress.total} complete (${progress.percentage}%).`,
        cards: [{ type: "goal", data: updated }],
        tools: [
          createToolCall({
            toolName: "toggle_milestone",
            agentName: "GoalAgent",
            domain: "goal",
            access: "write",
            argsSummary: `goal="${updated.title}", milestone="${milestoneTitle}"`,
            resultSummary: `${progress.completed}/${progress.total} (${progress.percentage}%)`,
            durationMs: 25,
          }),
        ],
      };
    }

    // Try matching by ordinal index ("first milestone", "second milestone") on an explicitly named or active context goal
    const ordinal = extractOrdinalIndex(prompt);
    const explicitGoalQuote = quotedForMilestone[0] ?? null;
    const matchedGoal = findBestEntityMatch(
      allGoalsForMilestone,
      prompt,
      explicitGoalQuote,
      context,
      "goal",
    );
    const contextGoal =
      quotedForMilestone.length === 0 && context.lastEntityType === "goal" && context.lastEntityId
        ? (allGoalsForMilestone.find((g) => g.id === context.lastEntityId) ?? null)
        : null;
    const targetGoal = matchedGoal ?? contextGoal;

    if (ordinal !== null && !targetGoal) {
      if (explicitGoalQuote) {
        return {
          agent: "GoalAgent",
          markdown: `I couldn't find a goal matching **"${explicitGoalQuote}"**. Check the title or ask me to list your goals.`,
          cards: [],
          tools: [
            createToolCall({
              toolName: "search_goals",
              agentName: "GoalAgent",
              domain: "goal",
              access: "read",
              argsSummary: `query="${explicitGoalQuote}"`,
              resultSummary: "No matching goal found",
              durationMs: 16,
            }),
          ],
        };
      }
      const activeTitles = allGoalsForMilestone
        .filter((g) => g.status === "active")
        .slice(0, 5)
        .map((g) => `- **${g.title}**`);
      return {
        agent: "GoalAgent",
        markdown:
          activeTitles.length > 0
            ? [
                "Which goal's milestone would you like to update? Mention the goal title in your request:",
                "",
                ...activeTitles,
              ].join("\n")
            : "Which goal's milestone would you like to update? Specify the goal title in quotes.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_goals",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: "clarify target goal for milestone",
            resultSummary: `${allGoalsForMilestone.length} goals available`,
            durationMs: 15,
          }),
        ],
      };
    }

    if (targetGoal && ordinal !== null) {
      const sorted = [...targetGoal.milestones].sort((a, b) => a.sortOrder - b.sortOrder);
      const resolvedIdx = ordinal === -1 ? sorted.length - 1 : ordinal;
      const milestone = sorted[resolvedIdx];

      if (milestone) {
        const shouldToggle = wantComplete
          ? !milestone.completed
          : wantIncomplete
            ? milestone.completed
            : true;

        const updated = shouldToggle
          ? store.toggleMilestone(targetGoal.id, milestone.id)
          : targetGoal;
        const progress = getGoalProgress(updated);
        const resultCompleted =
          updated.milestones.find((m) => m.id === milestone.id)?.completed ?? !milestone.completed;

        return {
          agent: "GoalAgent",
          markdown: `Marked **${milestone.title}** ${resultCompleted ? "complete" : "incomplete"} on **${updated.title}** — ${progress.completed}/${progress.total} (${progress.percentage}%).`,
          cards: [{ type: "goal", data: updated }],
          tools: [
            createToolCall({
              toolName: "toggle_milestone",
              agentName: "GoalAgent",
              domain: "goal",
              access: "write",
              argsSummary: `goal="${updated.title}", milestone="${milestone.title}"`,
              resultSummary: `${progress.completed}/${progress.total} (${progress.percentage}%)`,
              durationMs: 24,
            }),
          ],
        };
      }
    }

    return {
      agent: "GoalAgent",
      markdown:
        "I couldn't find that milestone. Try specifying the milestone name in quotes or check your active goals.",
      cards: [],
      tools: [
        createToolCall({
          toolName: "list_goals",
          agentName: "GoalAgent",
          domain: "goal",
          access: "read",
          argsSummary: "milestone lookup",
          resultSummary: "No matching milestone found",
          durationMs: 16,
        }),
      ],
    };
  }

  // 5. Update goal status / title / target date / description (runs before create so "Set it to completed" updates instead of creating)
  const descUpdate = extractDescriptionUpdate(prompt);
  const isPronounFollowUp = isPronounFollowUpAdd(prompt);
  if (
    !isExplicitGoalCreate &&
    !isLeadingRead &&
    (/\b(?:mark|set|update|edit|change|rename|abandon|complete|reopen|reschedule|move)\b/i.test(
      prompt,
    ) ||
      descUpdate.isDescriptionRequest ||
      isPronounFollowUp)
  ) {
    const allGoals = store.listGoals({ limit: 100 }).data;
    const quoted = extractQuotedStrings(prompt);
    const unquotedPrompt = stripQuotedStrings(prompt);
    const renameTarget = extractRenameTarget(prompt);
    const targetQuote = quoted.find((q) => q !== renameTarget && q !== descUpdate.value) ?? null;
    const target = findBestEntityMatch(allGoals, prompt, targetQuote, context, "goal");

    if (target) {
      const nextStatus = extractGoalStatus(unquotedPrompt);
      const nextTargetDate = extractNaturalDate(unquotedPrompt, now);

      if (!renameTarget && !descUpdate.value && !nextStatus && !nextTargetDate) {
        return {
          agent: "GoalAgent",
          markdown: descUpdate.isDescriptionRequest
            ? `What description would you like to add to **${target.title}**? Try \`Set its description to "..."\`.`
            : `What would you like to change on **${target.title}**? You can update its status, target date, title, description, or milestones.`,
          cards: [{ type: "goal", data: target }],
          tools: [
            createToolCall({
              toolName: "get_goal_by_id",
              agentName: "GoalAgent",
              domain: "goal",
              access: "read",
              argsSummary: `goal="${target.title}"`,
              resultSummary: descUpdate.isDescriptionRequest
                ? "Waiting for description text"
                : "No field change specified",
              durationMs: 14,
            }),
          ],
        };
      }

      const updated = store.updateGoal({
        id: target.id,
        ...(renameTarget ? { title: renameTarget } : {}),
        ...(descUpdate.value ? { description: descUpdate.value } : {}),
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(nextTargetDate ? { targetDate: nextTargetDate } : {}),
      });

      const changes: string[] = [];
      const argParts: string[] = [`goal="${target.title}"`];
      if (renameTarget) {
        changes.push(`title → **${updated.title}**`);
        argParts.push(`title="${updated.title}"`);
      }
      if (descUpdate.value) {
        changes.push("description updated");
        argParts.push(`description="${descUpdate.value.slice(0, 40)}"`);
      }
      if (nextStatus) {
        changes.push(`status → **${updated.status}**`);
        argParts.push(`status=${updated.status}`);
      }
      if (nextTargetDate) {
        changes.push(`target date → **${nextTargetDate.slice(0, 10)}**`);
        argParts.push(`targetDate=${nextTargetDate.slice(0, 10)}`);
      }

      return {
        agent: "GoalAgent",
        markdown: `Updated goal **${updated.title}** (${changes.join(", ") || `status: **${updated.status}**`}).`,
        cards: [{ type: "goal", data: updated }],
        tools: [
          createToolCall({
            toolName: "update_goal",
            agentName: "GoalAgent",
            domain: "goal",
            access: "write",
            argsSummary: argParts.join(", "),
            resultSummary: `Updated "${updated.title}"`,
            durationMs: 25,
          }),
        ],
      };
    }

    const isLeadingGoalUpdate =
      /^\s*(?:please\s+)?(?:mark|update|edit|rename|abandon|reschedule|reopen)\b/i.test(prompt);
    if (
      targetQuote !== null ||
      descUpdate.isDescriptionRequest ||
      isPronounFollowUp ||
      isLeadingGoalUpdate
    ) {
      const missingLabel = targetQuote ? ` matching **"${targetQuote}"**` : " to update";
      return {
        agent: "GoalAgent",
        markdown: `I couldn't find a goal${missingLabel}. Check the title or ask me to list your goals.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_goals",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: `query="${targetQuote ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching goal found",
            durationMs: 16,
          }),
        ],
      };
    }
  }

  // 6. Create goal (explicit CRUD or aspirational goal with smart default milestones)
  const isCreateIntent =
    isExplicitGoalCreate || /\b(?:create|add|new|start|set|track)\b/i.test(prompt);

  if (isExplicitGoalCreate || (isCreateIntent && !isLeadingRead)) {
    const unquotedPrompt = stripQuotedStrings(prompt);
    const targetDate = extractNaturalDate(unquotedPrompt, now);
    const title = extractGoalTitle(prompt, Boolean(targetDate));
    const category = extractGoalCategory(prompt);
    const explicitMilestones = extractMilestones(prompt);
    const milestoneTitles =
      explicitMilestones.length > 0
        ? explicitMilestones
        : isAspirational
          ? generateSmartMilestones(title, category)
          : [];

    const goal = store.createGoal({
      title,
      category,
      targetDate,
      status: "active",
      milestones: milestoneTitles.map((mTitle, idx) => ({
        title: mTitle,
        completed: false,
        sortOrder: idx,
      })),
    });

    const categoryPrefix = goal.category === "other" ? "" : `${goal.category} `;
    const milestoneNote =
      goal.milestones.length > 0 ? ` with ${goal.milestones.length} milestones` : "";

    return {
      agent: "GoalAgent",
      markdown: `Created ${categoryPrefix}goal **${goal.title}**${milestoneNote}.`,
      cards: [{ type: "goal", data: goal }],
      tools: [
        createToolCall({
          toolName: "create_goal",
          agentName: "GoalAgent",
          domain: "goal",
          access: "write",
          argsSummary: `title="${goal.title}", category=${goal.category}, milestones=${goal.milestones.length}`,
          resultSummary: `Created "${goal.title}"`,
          durationMs: 30,
        }),
      ],
    };
  }

  // 7. Search goals ("Search my goals for marathon", "Find goals about sleep")
  const searchMatch =
    /\b(?:search|find)\s+(?:my\s+)?goals?\s+(?:for\s+(?:anything\s+(?:about|related\s+to)\s+)?|about\s+|matching\s+|related\s+to\s+|with\s+)(.+)$/i.exec(
      prompt,
    );
  if (searchMatch?.[1]) {
    const rawTerm =
      extractQuotedStrings(searchMatch[1])[0] ?? searchMatch[1].replace(/[?!.]+$/, "").trim();
    const terms = expandSearchTerms(rawTerm);
    const matches = store
      .listGoals({ limit: 100 })
      .data.filter((g) =>
        matchesAnyTerm(
          [g.title, g.description, g.category, ...g.milestones.map((m) => m.title)],
          terms,
        ),
      );

    if (matches.length === 0) {
      return {
        agent: "GoalAgent",
        markdown: `No goals found matching **"${rawTerm}"**.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_goals",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: `query="${rawTerm}"`,
            resultSummary: "0 matches",
            durationMs: 18,
          }),
        ],
      };
    }

    return {
      agent: "GoalAgent",
      markdown: [
        `Found **${matches.length} ${matches.length === 1 ? "goal" : "goals"}** matching **"${rawTerm}"**:`,
        "",
        ...matches.map(formatGoalDetail),
      ].join("\n\n"),
      cards: matches.map((data) => ({ type: "goal", data })),
      tools: [
        createToolCall({
          toolName: "search_goals",
          agentName: "GoalAgent",
          domain: "goal",
          access: "read",
          argsSummary: `query="${rawTerm}"`,
          resultSummary: `${matches.length} ${matches.length === 1 ? "match" : "matches"}`,
          durationMs: 20,
        }),
      ],
    };
  }

  // 8. Progress report on a specific named goal (quoted or unquoted)
  const quoted = extractQuotedStrings(prompt);
  if (/\b(?:progress|status|how\s+am\s+i|how's|check|detail)\b/i.test(prompt)) {
    const allGoals = store.listGoals({ limit: 100 }).data;
    const target = findBestEntityMatch(allGoals, prompt, quoted[0] ?? null, context, "goal");
    if (target) {
      const { completed, total, percentage } = getGoalProgress(target);
      const remaining = target.milestones.filter((m) => !m.completed);

      const summaryLine =
        total === 0
          ? "No milestones added yet."
          : remaining.length > 0
            ? `**${completed} of ${total}** complete (**${percentage}%**). Next up: **${remaining[0].title}**.`
            : `All **${total}** milestones are complete (**100%**)!`;

      return {
        agent: "GoalAgent",
        markdown: [
          `Here is your progress on **${target.title}**:`,
          "",
          formatGoalDetail(target),
          "",
          summaryLine,
        ].join("\n"),
        cards: [{ type: "goal", data: target }],
        tools: [
          createToolCall({
            toolName: "get_goal_by_id",
            agentName: "GoalAgent",
            domain: "goal",
            access: "read",
            argsSummary: `goal="${target.title}"`,
            resultSummary: `${completed}/${total} milestones (${percentage}%)`,
            durationMs: 17,
          }),
        ],
      };
    }
  }

  // 9. List goals with optional status (active, completed, abandoned, all) and category filters
  const wantCompleted = /\b(?:completed|achieved|finished|done)\b/i.test(prompt);
  const wantAbandoned = /\b(?:abandoned|dropped|paused|cancel(?:led|ed)?)\b/i.test(prompt);
  const wantActive = /\bactive\b/i.test(prompt);
  const categoryFilter = extractExplicitGoalCategoryFilter(prompt);
  const wantAll =
    /\ball\s+(?:my\s+)?goals\b/i.test(prompt) && !wantActive && !wantCompleted && !wantAbandoned;

  const statusFilter: GoalStatus | undefined = wantCompleted
    ? "completed"
    : wantAbandoned
      ? "abandoned"
      : wantActive
        ? "active"
        : wantAll || categoryFilter
          ? undefined
          : "active";

  const goals = store.listGoals({
    status: statusFilter,
    category: categoryFilter,
    limit: 100,
  }).data;

  const filterParts: string[] = [];
  if (statusFilter) filterParts.push(`status=${statusFilter}`);
  if (categoryFilter) filterParts.push(`category=${categoryFilter}`);
  const argsSummary = filterParts.length > 0 ? filterParts.join(", ") : "all goals";

  const descriptorParts: string[] = [];
  if (statusFilter) descriptorParts.push(statusFilter);
  if (categoryFilter) descriptorParts.push(categoryFilter);
  const descriptor = descriptorParts.length > 0 ? `${descriptorParts.join(" ")} ` : "";

  if (goals.length === 0) {
    return {
      agent: "GoalAgent",
      markdown: descriptor
        ? `No ${descriptor.trim()} goals found.`
        : "You have no active goals yet. Ask me to create one with milestones!",
      cards: [],
      tools: [
        createToolCall({
          toolName: "list_goals",
          agentName: "GoalAgent",
          domain: "goal",
          access: "read",
          argsSummary,
          resultSummary: "0 goals",
          durationMs: 15,
        }),
      ],
    };
  }

  const totalMilestones = goals.reduce((acc, g) => acc + g.milestones.length, 0);
  const completedMilestones = goals.reduce(
    (acc, g) => acc + g.milestones.filter((m) => m.completed).length,
    0,
  );
  const overallPct =
    totalMilestones > 0 ? Math.round((completedMilestones / totalMilestones) * 100) : 0;

  return {
    agent: "GoalAgent",
    markdown: [
      `You have **${goals.length} ${descriptor}${goals.length === 1 ? "goal" : "goals"}** — **${completedMilestones}/${totalMilestones} milestones** completed overall (**${overallPct}%**):`,
      "",
      ...goals.map(formatGoalDetail),
    ].join("\n\n"),
    cards: goals.map((data) => ({ type: "goal", data })),
    tools: [
      createToolCall({
        toolName: "list_goals",
        agentName: "GoalAgent",
        domain: "goal",
        access: "read",
        argsSummary,
        resultSummary: `${goals.length} ${descriptor}${goals.length === 1 ? "goal" : "goals"}`,
        durationMs: 19,
      }),
    ],
  };
}
