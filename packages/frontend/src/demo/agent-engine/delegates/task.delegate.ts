import type { Task, TaskStatus } from "../../../types";
import type { DemoStore } from "../../demo-store";
import {
  capitalizeFirst,
  cleanExtractedTitle,
  expandSearchTerms,
  extractDescriptionUpdate,
  extractEntityTagFilter,
  extractExplicitCreateTaskStatus,
  extractNaturalDate,
  extractPriority,
  extractQuotedStrings,
  extractRenameTarget,
  extractTags,
  extractTaskStatus,
  findBestEntityMatch,
  formatShortDueDate,
  hasNegatedDestructiveVerb,
  isPronounFollowUpAdd,
  isTaskOverdue,
  matchesAnyTerm,
  stripQuotedStrings,
  stripTagClauses,
} from "../parsers";
import { type AgentResponse, type ConversationContext, createToolCall } from "../types";

const LEADING_TASK_READ_INTENT =
  /^\s*(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:show|list|search|find|what|which|overdue)\b/i;

const TASK_CREATE_MODIFIER =
  "(?:(?:new|high|normal|medium|low|urgent|pending|completed|in)[\\s-](?:priority[\\s-]|progress[\\s-])?)*";

const EXPLICIT_TASK_CREATE_PATTERN = new RegExp(
  `\\b(?:create|add|make|new)\\s+(?:(?:a|an)\\s+)?${TASK_CREATE_MODIFIER}(?:task|to-?do)\\b`,
  "i",
);

function formatDueClause(dueDate: string, now: Date): string {
  const formatted = formatShortDueDate(dueDate, now);
  return /^due\s+/i.test(formatted) ? formatted.replace(/^Due\b/, "due") : `due ${formatted}`;
}

function formatTaskLine(task: Task, now: Date): string {
  const details: string[] = [];
  if (task.priority === "high") details.push("High");
  else if (task.priority === "low") details.push("Low");
  if (task.dueDate && task.status !== "completed") {
    details.push(formatShortDueDate(task.dueDate, now));
  }
  const suffix = details.length > 0 ? ` — ${details.join(", ")}` : "";
  return `- **${task.title}**${suffix}`;
}

function extractSingleTaskTitle(prompt: string, stripDates = true): string {
  const quoted = extractQuotedStrings(stripTagClauses(prompt));
  if (quoted.length > 0) {
    return quoted[0];
  }

  const patterns = [
    /(?:called|titled|named)\s+(.+)$/i,
    /my\s+goal\s+(?:today\s+|right\s+now\s+|for\s+today\s+)?is\s+to\s+(.+)$/i,
    /remind\s+me\s+to\s+(.+)$/i,
    /(?:create|add|make|new)\s+(?:a\s+|an\s+)?(?:(?:high|normal|medium|low)[\s-]priority\s+)?(?:urgent\s+)?(?:task|to-?do)(?:\s*:\s*|\s+(?:to|for|about)\s+|\s+)(.+)$/i,
    /^\s*(?:just\s+)?(?:a|an)\s+(?:(?:high|normal|medium|low)[\s-]priority\s+)?(?:task|to-?do)(?:\s*:\s*|\s+(?:to|for|about)\s+|\s+)(.+)$/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(prompt);
    if (match?.[1]) {
      const cleaned = cleanExtractedTitle(match[1], { stripDates });
      if (cleaned) return capitalizeFirst(cleaned);
    }
  }

  const fallback = cleanExtractedTitle(
    prompt.replace(
      /^(?:please\s+)?(?:just\s+)?(?:create|add|make|new)\s+(?:(?:a|an)\s+)?(?:task|to-?do)?\s*:?\s*/i,
      "",
    ),
    { stripDates },
  );
  return capitalizeFirst(fallback || "New task");
}

function isBatchCreatePrompt(prompt: string): boolean {
  return /\b(?:create|add)\s+(?:\d+|multiple|several|three|two|four|five)\s+tasks?\b/i.test(prompt);
}

function extractBatchTaskTitles(prompt: string): string[] {
  const beforeTags = prompt.split(
    /\s*(?:—|--|-)\s*(?:all\s+)?tagged|\s+all\s+tagged|\s+with\s+tags?/i,
  )[0];
  const quoted = extractQuotedStrings(beforeTags);
  if (quoted.length >= 2) {
    return quoted;
  }

  const colonIdx = beforeTags.indexOf(":");
  if (colonIdx !== -1) {
    const listPart = beforeTags.slice(colonIdx + 1);
    return listPart
      .split(/,|;|\band\b/i)
      .map((s) => cleanExtractedTitle(s))
      .filter((s) => s.length > 0)
      .map(capitalizeFirst);
  }

  return [];
}

export function runTaskDelegate(
  prompt: string,
  store: DemoStore,
  context: ConversationContext,
  now: Date = new Date(),
): AgentResponse {
  // 1. Batch create tasks
  if (isBatchCreatePrompt(prompt)) {
    const titles = extractBatchTaskTitles(prompt);
    if (titles.length > 0) {
      const priority = extractPriority(prompt) ?? "normal";
      const dueDate = extractNaturalDate(prompt, now);
      const tags = extractTags(prompt);
      const created = titles.map((title) => store.createTask({ title, priority, dueDate, tags }));

      const tagSummary = tags.length > 0 ? ` tagged ${tags.join(", ")}` : "";
      const lines = created.map((t) => formatTaskLine(t, now));
      const tools = created.map((t, idx) =>
        createToolCall({
          toolName: "create_task",
          agentName: "TaskAgent",
          domain: "task",
          access: "write",
          argsSummary: `title="${t.title}"${tags.length > 0 ? `, tags=[${tags.join(", ")}]` : ""}`,
          resultSummary: `Created "${t.title}"`,
          durationMs: 22 + idx * 4,
        }),
      );

      return {
        agent: "TaskAgent",
        markdown: `Added **${created.length} tasks**${tagSummary}:\n\n${lines.join("\n")}`,
        cards: created.map((data) => ({ type: "task", data })),
        tools,
      };
    }
  }

  const isLeadingRead = LEADING_TASK_READ_INTENT.test(prompt);
  const isExplicitCreate =
    !isLeadingRead &&
    (EXPLICIT_TASK_CREATE_PATTERN.test(prompt) ||
      /\b(?:create\b|my\s+goal\s+(?:today\s+|right\s+now\s+|for\s+today\s+)?is\s+to|remind\s+me\s+to)\b/i.test(
        prompt,
      ));

  if (!isExplicitCreate && hasNegatedDestructiveVerb(prompt)) {
    return {
      agent: "TaskAgent",
      markdown: "Understood — no changes were made to your tasks.",
      cards: [],
      tools: [],
    };
  }

  // 2. Delete task
  if (!isExplicitCreate && /\b(?:delete|remove|trash)\b/i.test(prompt)) {
    const allTasks = store.listTasks({ limit: 100 }).data;
    const quoted = extractQuotedStrings(prompt);
    const target = findBestEntityMatch(allTasks, prompt, quoted[0] ?? null, context, "task");

    if (!target) {
      return {
        agent: "TaskAgent",
        markdown:
          "I couldn't find a matching task to delete. Specify the task title in quotes or list your tasks first.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: `query="${quoted[0] ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching task found",
            durationMs: 16,
          }),
        ],
      };
    }

    store.deleteTask(target.id);
    return {
      agent: "TaskAgent",
      markdown: `Deleted task **${target.title}**.`,
      cards: [],
      tools: [
        createToolCall({
          toolName: "delete_task",
          agentName: "TaskAgent",
          domain: "task",
          access: "write",
          argsSummary: `id=${target.id.slice(0, 8)} ("${target.title}")`,
          resultSummary: `Deleted "${target.title}"`,
          durationMs: 24,
        }),
      ],
    };
  }

  // 3. Batch or single update (status, priority, due date, rename, tags, description)
  const descUpdate = extractDescriptionUpdate(prompt);
  const isPronounFollowUp = isPronounFollowUpAdd(prompt);
  const isMarkOrUpdate =
    !isExplicitCreate &&
    !isLeadingRead &&
    (/\b(?:mark|set|change|update|edit|move|reschedule|complete|finish|rename|tag|reopen|check\s+(?:it|that|this)\s+off|check\s+off|make\s+(?:it|that|this)|add\s+tags?)\b/i.test(
      prompt,
    ) ||
      descUpdate.isDescriptionRequest ||
      isPronounFollowUp);

  if (isMarkOrUpdate) {
    const allTasks = store.listTasks({ limit: 100 }).data;
    const targetPrompt = stripTagClauses(prompt);
    const targetQuoted = extractQuotedStrings(targetPrompt);
    const unquotedPrompt = stripQuotedStrings(prompt);
    const renameTarget = extractRenameTarget(prompt);
    const nextStatus = extractTaskStatus(unquotedPrompt);
    const nextPriority = extractPriority(unquotedPrompt);
    const nextDueDate = extractNaturalDate(unquotedPrompt, now);
    const nextTags = extractTags(prompt);
    const hasCompletionVerb =
      /\b(?:done|complete|completed|finished|check\s+(?:them|it|that|this)\s+off|check\s+off)\b/i.test(
        unquotedPrompt,
      );

    // Check if multiple quoted task titles match existing tasks (excluding quoted tags), preferring exact matches
    const matchedMultiple: Task[] = [];
    if (!renameTarget && !descUpdate.isDescriptionRequest) {
      for (const q of targetQuoted) {
        const lower = q.toLowerCase();
        const found =
          allTasks.find((t) => t.title.toLowerCase() === lower) ??
          allTasks.find((t) => t.title.toLowerCase().includes(lower));
        if (found && !matchedMultiple.some((m) => m.id === found.id)) {
          matchedMultiple.push(found);
        }
      }
    }

    if (matchedMultiple.length > 1) {
      const statusToApply: TaskStatus | undefined =
        nextStatus ?? (hasCompletionVerb ? "completed" : undefined);

      if (!statusToApply && !nextPriority && !nextDueDate && nextTags.length === 0) {
        const titlesList = matchedMultiple.map((t) => `**${t.title}**`).join(" and ");
        return {
          agent: "TaskAgent",
          markdown: `What would you like to change on ${titlesList}? You can update their status, priority, due date, or tags.`,
          cards: matchedMultiple.map((data) => ({ type: "task", data })),
          tools: [
            createToolCall({
              toolName: "list_tasks",
              agentName: "TaskAgent",
              domain: "task",
              access: "read",
              argsSummary: `${matchedMultiple.length} tasks`,
              resultSummary: "No field change specified",
              durationMs: 14,
            }),
          ],
        };
      }

      const ids = matchedMultiple.map((t) => t.id);

      if (nextTags.length > 0) {
        for (const task of matchedMultiple) {
          store.updateTask({
            id: task.id,
            ...(statusToApply ? { status: statusToApply } : {}),
            ...(nextPriority ? { priority: nextPriority } : {}),
            ...(nextDueDate ? { dueDate: nextDueDate } : {}),
            tags: [...new Set([...task.tags, ...nextTags])],
          });
        }
      } else {
        store.bulkUpdateTasks(ids, {
          ...(statusToApply ? { status: statusToApply } : {}),
          ...(nextPriority ? { priority: nextPriority } : {}),
          ...(nextDueDate ? { dueDate: nextDueDate } : {}),
        });
      }

      const updated = ids.map((id) => store.getTaskById(id)).filter((t): t is Task => t !== null);
      const titlesList = updated.map((t) => `**${t.title}**`).join(" and ");
      const changeParts: string[] = [];
      const argParts: string[] = [`${updated.length} tasks`];
      if (statusToApply) {
        changeParts.push(`status → **${statusToApply.replace("_", " ")}**`);
        argParts.push(`status=${statusToApply}`);
      }
      if (nextPriority) {
        changeParts.push(`priority → **${nextPriority}**`);
        argParts.push(`priority=${nextPriority}`);
      }
      if (nextDueDate) {
        changeParts.push(`due date → **${formatShortDueDate(nextDueDate, now)}**`);
        argParts.push(`dueDate=${nextDueDate.slice(0, 10)}`);
      }
      if (nextTags.length > 0) {
        changeParts.push(`tags added: \`${nextTags.join("`, `")}\``);
        argParts.push(`tags=[${nextTags.join(", ")}]`);
      }

      const onlyStatusChanged = Boolean(statusToApply) && changeParts.length === 1;
      const summary = onlyStatusChanged
        ? `Marked ${titlesList} as **${statusToApply!.replace("_", " ")}**.`
        : `Updated ${titlesList} (${changeParts.join(", ") || "saved changes"}).`;

      return {
        agent: "TaskAgent",
        markdown: summary,
        cards: updated.map((data) => ({ type: "task", data })),
        tools: [
          createToolCall({
            toolName: "bulk_update_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "write",
            argsSummary: argParts.join(", "),
            resultSummary: `Updated ${updated.length} tasks`,
            durationMs: 32,
          }),
        ],
      };
    }

    // For rename or description updates, avoid treating the new payload string as the target title
    const targetQuote =
      targetQuoted.find((q) => q !== renameTarget && q !== descUpdate.value) ?? null;
    const singleTarget = findBestEntityMatch(allTasks, targetPrompt, targetQuote, context, "task");

    if (singleTarget) {
      const statusToSet = nextStatus ?? (hasCompletionVerb ? "completed" : undefined);

      if (
        !renameTarget &&
        !descUpdate.value &&
        !statusToSet &&
        !nextPriority &&
        !nextDueDate &&
        nextTags.length === 0
      ) {
        return {
          agent: "TaskAgent",
          markdown: descUpdate.isDescriptionRequest
            ? `What description would you like to add to **${singleTarget.title}**? Try \`Set its description to "..."\`.`
            : `What would you like to change on **${singleTarget.title}**? You can update its status, priority, due date, tags, title, or description.`,
          cards: [{ type: "task", data: singleTarget }],
          tools: [
            createToolCall({
              toolName: "get_task_by_id",
              agentName: "TaskAgent",
              domain: "task",
              access: "read",
              argsSummary: `task="${singleTarget.title}"`,
              resultSummary: descUpdate.isDescriptionRequest
                ? "Waiting for description text"
                : "No field change specified",
              durationMs: 14,
            }),
          ],
        };
      }

      const mergedTags =
        nextTags.length > 0 ? [...new Set([...singleTarget.tags, ...nextTags])] : undefined;

      const updated = store.updateTask({
        id: singleTarget.id,
        ...(renameTarget ? { title: renameTarget } : {}),
        ...(descUpdate.value ? { description: descUpdate.value } : {}),
        ...(statusToSet ? { status: statusToSet } : {}),
        ...(nextPriority ? { priority: nextPriority } : {}),
        ...(nextDueDate ? { dueDate: nextDueDate } : {}),
        ...(mergedTags ? { tags: mergedTags } : {}),
      });

      const changes: string[] = [];
      const argParts: string[] = [`task="${singleTarget.title}"`];
      if (renameTarget) {
        changes.push(`title → **${updated.title}**`);
        argParts.push(`title="${updated.title}"`);
      }
      if (descUpdate.value) {
        changes.push("description updated");
        argParts.push(`description="${descUpdate.value.slice(0, 40)}"`);
      }
      if (statusToSet) {
        changes.push(`status → **${statusToSet.replace("_", " ")}**`);
        argParts.push(`status=${statusToSet}`);
      }
      if (nextPriority) {
        changes.push(`priority → **${nextPriority}**`);
        argParts.push(`priority=${nextPriority}`);
      }
      if (nextDueDate) {
        changes.push(`due date → **${formatShortDueDate(nextDueDate, now)}**`);
        argParts.push(`dueDate=${nextDueDate.slice(0, 10)}`);
      }
      if (nextTags.length > 0) {
        changes.push(`tags added: \`${nextTags.join("`, `")}\``);
        argParts.push(`tags=[${updated.tags.join(", ")}]`);
      }

      const onlyStatusChanged = Boolean(statusToSet) && changes.length === 1;
      const summary = onlyStatusChanged
        ? `Marked **${updated.title}** as **${statusToSet!.replace("_", " ")}**.`
        : `Updated **${updated.title}** (${changes.join(", ") || "saved changes"}).`;

      return {
        agent: "TaskAgent",
        markdown: summary,
        cards: [{ type: "task", data: updated }],
        tools: [
          createToolCall({
            toolName: "update_task",
            agentName: "TaskAgent",
            domain: "task",
            access: "write",
            argsSummary: argParts.join(", "),
            resultSummary: `Updated "${updated.title}"`,
            durationMs: 26,
          }),
        ],
      };
    }

    const isExplicitUpdateTarget =
      targetQuote !== null ||
      descUpdate.isDescriptionRequest ||
      isPronounFollowUp ||
      /^\s*(?:please\s+)?(?:mark|update|edit|rename|reschedule|tag|reopen|check\s+off)\b/i.test(
        prompt,
      );
    if (isExplicitUpdateTarget) {
      const missingLabel = targetQuote ? ` matching **"${targetQuote}"**` : " to update";
      return {
        agent: "TaskAgent",
        markdown: `I couldn't find a task${missingLabel}. Check the title or ask me to list your tasks.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: `query="${targetQuote ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching task found",
            durationMs: 16,
          }),
        ],
      };
    }
  }

  // 4. Task statistics
  if (
    !isExplicitCreate &&
    /\b(?:stat(?:istic)?s?|how\s+many|count|breakdown|metrics?)\b/i.test(prompt)
  ) {
    const allTasks = store.listTasks({ limit: 100 }).data;
    const pending = allTasks.filter((t) => t.status === "pending").length;
    const inProgress = allTasks.filter((t) => t.status === "in_progress").length;
    const completed = allTasks.filter((t) => t.status === "completed").length;
    const high = allTasks.filter((t) => t.priority === "high").length;
    const normal = allTasks.filter((t) => t.priority === "normal").length;
    const low = allTasks.filter((t) => t.priority === "low").length;
    const overdue = allTasks.filter((t) => isTaskOverdue(t.dueDate, t.status, now)).length;
    const completionRate =
      allTasks.length > 0 ? Math.round((completed / allTasks.length) * 100) : 0;

    return {
      agent: "TaskAgent",
      markdown: [
        `## Task Statistics (**${allTasks.length} total**)`,
        "",
        `- **Status:** ${pending} pending · ${inProgress} in progress · ${completed} completed (${completionRate}% done)`,
        `- **Priority:** ${high} high · ${normal} normal · ${low} low`,
        `- **Overdue:** ${overdue}`,
      ].join("\n"),
      cards: [],
      tools: [
        createToolCall({
          toolName: "get_task_statistics",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: "workspace tasks",
          resultSummary: `${allTasks.length} total (${completed} completed, ${overdue} overdue)`,
          durationMs: 18,
        }),
      ],
    };
  }

  // 5. Create a single task
  const isCreateIntent =
    isExplicitCreate ||
    /\b(?:create|add|new|make|remind\s+me\s+to)\b/i.test(prompt) ||
    /\bmy\s+goal\s+(?:today\s+|right\s+now\s+|for\s+today\s+)?is\s+to\b/i.test(prompt) ||
    /^\s*(?:just\s+)?(?:a|an)\s+(?:task|to-?do)\b/i.test(prompt);

  if (isExplicitCreate || (isCreateIntent && !isLeadingRead)) {
    const unquotedPrompt = stripQuotedStrings(prompt);
    const priority = extractPriority(unquotedPrompt) ?? "normal";
    const status = extractExplicitCreateTaskStatus(unquotedPrompt) ?? "pending";
    const dueDate = extractNaturalDate(unquotedPrompt, now);
    const title = extractSingleTaskTitle(prompt, Boolean(dueDate));
    const tags = extractTags(prompt);

    const task = store.createTask({
      title,
      priority,
      status,
      dueDate,
      tags,
    });

    const details: string[] = [];
    if (task.priority !== "normal") details.push(`${task.priority} priority`);
    if (task.dueDate) details.push(formatDueClause(task.dueDate, now));
    if (task.tags.length > 0) details.push(`tagged ${task.tags.join(", ")}`);

    const argParts = [`title="${task.title}"`, `priority=${task.priority}`];
    if (task.dueDate) argParts.push(`due=${task.dueDate.slice(0, 10)}`);
    if (task.tags.length > 0) argParts.push(`tags=[${task.tags.join(", ")}]`);

    const detailSuffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    return {
      agent: "TaskAgent",
      markdown: `Added **${task.title}**${detailSuffix}.`,
      cards: [{ type: "task", data: task }],
      tools: [
        createToolCall({
          toolName: "create_task",
          agentName: "TaskAgent",
          domain: "task",
          access: "write",
          argsSummary: argParts.join(", "),
          resultSummary: `Created "${task.title}"`,
          durationMs: 28,
        }),
      ],
    };
  }

  // 6. Overdue tasks query
  if (/\boverdue\b/i.test(prompt)) {
    const allTasks = store.listTasks({ limit: 100, sortBy: "dueDate", sortOrder: "asc" }).data;
    const overdue = allTasks.filter((t) => isTaskOverdue(t.dueDate, t.status, now));

    if (overdue.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: "Great news — you have **no overdue tasks** right now!",
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: "filter=overdue, sortBy=dueDate",
            resultSummary: "0 overdue tasks",
            durationMs: 17,
          }),
        ],
      };
    }

    const lines = overdue.map((t) => formatTaskLine(t, now));
    return {
      agent: "TaskAgent",
      markdown: [
        `You have **${overdue.length} overdue ${overdue.length === 1 ? "task" : "tasks"}**:`,
        "",
        ...lines,
      ].join("\n"),
      cards: overdue.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: "filter=overdue, sortBy=dueDate",
          resultSummary: `${overdue.length} overdue ${overdue.length === 1 ? "task" : "tasks"}`,
          durationMs: 19,
        }),
      ],
    };
  }

  // 7. Tag-filtered tasks ("Show tasks tagged engineering")
  const tagFilter = extractEntityTagFilter(prompt, "task");
  if (tagFilter) {
    const matches = store.listTasks({ tag: tagFilter, limit: 100 }).data;
    if (matches.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: `No tasks found tagged \`${tagFilter}\`.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: `tag="${tagFilter}"`,
            resultSummary: "0 tasks",
            durationMs: 16,
          }),
        ],
      };
    }

    return {
      agent: "TaskAgent",
      markdown: [
        `Found **${matches.length} ${matches.length === 1 ? "task" : "tasks"}** tagged \`${tagFilter}\`:`,
        "",
        ...matches.map((t) => formatTaskLine(t, now)),
      ].join("\n"),
      cards: matches.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: `tag="${tagFilter}"`,
          resultSummary: `${matches.length} ${matches.length === 1 ? "task" : "tasks"}`,
          durationMs: 18,
        }),
      ],
    };
  }

  // 8. Priority-filtered list (high, normal, or low; filters open accurately and labels accurately)
  const priorityFilter = extractPriority(prompt);
  if (priorityFilter) {
    const onlyOpen =
      /\b(?:pending|in[\s-]progress|incomplete|open|active|remaining)\b/i.test(prompt) &&
      !/\bcompleted\b/i.test(prompt);
    const filteredTasks = store
      .listTasks({ priority: priorityFilter, limit: 100, sortBy: "dueDate", sortOrder: "asc" })
      .data.filter((t) => (onlyOpen ? t.status !== "completed" : true));
    const label = onlyOpen ? `open ${priorityFilter}-priority` : `${priorityFilter}-priority`;

    if (filteredTasks.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: `No ${label} tasks found.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: onlyOpen
              ? `priority=${priorityFilter}, status!=completed`
              : `priority=${priorityFilter}`,
            resultSummary: "0 tasks",
            durationMs: 17,
          }),
        ],
      };
    }

    return {
      agent: "TaskAgent",
      markdown: [
        `Here are your **${filteredTasks.length} ${label} ${filteredTasks.length === 1 ? "task" : "tasks"}**:`,
        "",
        ...filteredTasks.map((t) => `${formatTaskLine(t, now)} *(${t.status.replace("_", " ")})*`),
      ].join("\n"),
      cards: filteredTasks.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: onlyOpen
            ? `priority=${priorityFilter}, status!=completed`
            : `priority=${priorityFilter}`,
          resultSummary: `${filteredTasks.length} ${label} ${filteredTasks.length === 1 ? "task" : "tasks"}`,
          durationMs: 20,
        }),
      ],
    };
  }

  // 9. In-progress tasks
  if (/\bin[\s-]progress\b/i.test(prompt)) {
    const inProgress = store.listTasks({
      status: "in_progress",
      limit: 100,
      sortBy: "dueDate",
      sortOrder: "asc",
    }).data;

    if (inProgress.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: "You currently have **no tasks in progress**.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: "status=in_progress",
            resultSummary: "0 tasks",
            durationMs: 16,
          }),
        ],
      };
    }

    return {
      agent: "TaskAgent",
      markdown: [
        `You have **${inProgress.length} ${inProgress.length === 1 ? "task" : "tasks"} in progress**:`,
        "",
        ...inProgress.map((t) => formatTaskLine(t, now)),
      ].join("\n"),
      cards: inProgress.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: "status=in_progress, sortBy=dueDate",
          resultSummary: `${inProgress.length} in-progress tasks`,
          durationMs: 19,
        }),
      ],
    };
  }

  // 10. Incomplete / pending / open tasks
  if (/\b(?:incomplete|open|remaining|unfinished|not\s+done|pending)\b/i.test(prompt)) {
    const allTasks = store.listTasks({ limit: 100, sortBy: "priority", sortOrder: "desc" }).data;
    const onlyPending =
      /\bpending\b/i.test(prompt) && !/\b(?:incomplete|open|in[\s-]progress)\b/i.test(prompt);
    const filtered = allTasks.filter((t) =>
      onlyPending ? t.status === "pending" : t.status !== "completed",
    );

    if (filtered.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: "All tasks are completed — nothing remaining!",
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: onlyPending ? "status=pending" : "status!=completed",
            resultSummary: "0 tasks",
            durationMs: 16,
          }),
        ],
      };
    }

    const inProg = filtered.filter((t) => t.status === "in_progress");
    const pend = filtered.filter((t) => t.status === "pending");
    const sections: string[] = [
      `You have **${filtered.length} ${onlyPending ? "pending" : "incomplete"} tasks**:`,
    ];

    if (inProg.length > 0) {
      sections.push(
        "",
        `## In Progress (${inProg.length})`,
        ...inProg.map((t) => formatTaskLine(t, now)),
      );
    }
    if (pend.length > 0) {
      sections.push("", `## Pending (${pend.length})`, ...pend.map((t) => formatTaskLine(t, now)));
    }

    return {
      agent: "TaskAgent",
      markdown: sections.join("\n"),
      cards: filtered.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: onlyPending ? "status=pending" : "status!=completed",
          resultSummary: `${filtered.length} ${onlyPending ? "pending" : "incomplete"} tasks`,
          durationMs: 20,
        }),
      ],
    };
  }

  // 11. Completed tasks
  if (/\b(?:completed|done|finished)\b/i.test(prompt) && /\b(?:show|list|what)\b/i.test(prompt)) {
    const completed = store.listTasks({ status: "completed", limit: 100 }).data;
    return {
      agent: "TaskAgent",
      markdown:
        completed.length > 0
          ? `You have completed **${completed.length} tasks**:\n\n${completed.map((t) => `- ~~${t.title}~~`).join("\n")}`
          : "No completed tasks yet.",
      cards: completed.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: "status=completed",
          resultSummary: `${completed.length} completed tasks`,
          durationMs: 17,
        }),
      ],
    };
  }

  // 12. Search tasks
  const searchMatch =
    /\b(?:search|find)\s+(?:my\s+)?tasks?\s+(?:for|about|matching|with)\s+(.+)$/i.exec(prompt);
  if (searchMatch?.[1]) {
    const rawTerm =
      extractQuotedStrings(searchMatch[1])[0] ?? searchMatch[1].replace(/[?!.]+$/, "").trim();
    const terms = expandSearchTerms(rawTerm);
    const matches = store
      .listTasks({ limit: 100 })
      .data.filter((t) => matchesAnyTerm([t.title, t.description, ...t.tags], terms));

    if (matches.length === 0) {
      return {
        agent: "TaskAgent",
        markdown: `No tasks matched **"${rawTerm}"**.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_tasks",
            agentName: "TaskAgent",
            domain: "task",
            access: "read",
            argsSummary: `query="${rawTerm}"`,
            resultSummary: "0 matches",
            durationMs: 19,
          }),
        ],
      };
    }

    return {
      agent: "TaskAgent",
      markdown: `Found **${matches.length} ${matches.length === 1 ? "task" : "tasks"}** matching **"${rawTerm}"**:\n\n${matches.map((t) => formatTaskLine(t, now)).join("\n")}`,
      cards: matches.map((data) => ({ type: "task", data })),
      tools: [
        createToolCall({
          toolName: "search_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: `query="${rawTerm}"`,
          resultSummary: `${matches.length} ${matches.length === 1 ? "match" : "matches"}`,
          durationMs: 21,
        }),
      ],
    };
  }

  // 13. Default: list all tasks grouped by status
  const allTasks = store.listTasks({ limit: 100, sortBy: "priority", sortOrder: "desc" }).data;
  if (allTasks.length === 0) {
    return {
      agent: "TaskAgent",
      markdown: "You have no tasks yet. Try asking me to create one!",
      cards: [],
      tools: [
        createToolCall({
          toolName: "list_tasks",
          agentName: "TaskAgent",
          domain: "task",
          access: "read",
          argsSummary: "all tasks",
          resultSummary: "0 tasks",
          durationMs: 15,
        }),
      ],
    };
  }

  const inProgress = allTasks.filter((t) => t.status === "in_progress");
  const pending = allTasks.filter((t) => t.status === "pending");
  const completed = allTasks.filter((t) => t.status === "completed");

  const sections: string[] = [
    `You have **${allTasks.length} tasks** (${inProgress.length} in progress, ${pending.length} pending, ${completed.length} completed):`,
  ];

  if (inProgress.length > 0) {
    sections.push(
      "",
      `## In Progress (${inProgress.length})`,
      ...inProgress.map((t) => formatTaskLine(t, now)),
    );
  }
  if (pending.length > 0) {
    sections.push(
      "",
      `## Pending (${pending.length})`,
      ...pending.map((t) => formatTaskLine(t, now)),
    );
  }
  if (completed.length > 0) {
    sections.push(
      "",
      `## Completed (${completed.length})`,
      ...completed.map((t) => `- ~~${t.title}~~`),
    );
  }

  return {
    agent: "TaskAgent",
    markdown: sections.join("\n"),
    cards: allTasks.map((data) => ({ type: "task", data })),
    tools: [
      createToolCall({
        toolName: "list_tasks",
        agentName: "TaskAgent",
        domain: "task",
        access: "read",
        argsSummary: "all tasks, sortBy=priority",
        resultSummary: `${allTasks.length} tasks`,
        durationMs: 19,
      }),
    ],
  };
}
