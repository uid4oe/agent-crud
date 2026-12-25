import {
  GOAL_CATEGORY_LABELS,
  GOAL_STATUS_LABELS,
  NOTE_CATEGORY_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  WORKSPACE_LIST_LIMIT,
} from "../config";
import type { Goal, Note, Task } from "../types";
import { toDateInputValue } from "./date";

export interface WorkspaceExportData {
  tasks: Task[];
  notes: Note[];
  goals: Goal[];
}

const UNSAFE_FILENAME_CHARS = new Set(["<", ">", ":", '"', "/", "\\", "|", "?", "*"]);
export const DEFAULT_MAX_EXPORT_PAGES = 200;

function sanitizeFilename(filename: string): string {
  const trimmed = filename.trim().replace(/^[./\\]+/, "");
  let sanitized = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || UNSAFE_FILENAME_CHARS.has(ch)) {
      sanitized += "-";
    } else {
      sanitized += ch;
    }
  }
  const finalName = sanitized.replace(/^\.+/, "").trim();
  if (!finalName || /^-+$/.test(finalName)) {
    return "export.txt";
  }
  return finalName;
}

function sanitizeInlineText(text: string): string {
  const singleLine = text.replace(/[\r\n]+/g, " ");
  let result = "";
  for (let i = 0; i < singleLine.length; i++) {
    const code = singleLine.charCodeAt(i);
    if (code === 0x09) {
      result += " ";
    } else if (code <= 0x1f || code === 0x7f) {
      continue;
    } else {
      result += singleLine[i];
    }
  }
  return result.trim();
}

function formatTags(tags: string[] | undefined): string {
  if (!tags || tags.length === 0) return "";
  return tags
    .map((tag) => sanitizeInlineText(tag))
    .filter(Boolean)
    .map((tag) => `#${tag}`)
    .join(", ");
}

function formatTaskBlock(task: Task, headingLevel: 1 | 3): string {
  const prefix = "#".repeat(headingLevel);
  const title = sanitizeInlineText(task.title) || "Untitled Task";
  const lines: string[] = [`${prefix} ${title}`, ""];

  lines.push(`- **Status:** ${TASK_STATUS_LABELS[task.status] ?? task.status}`);
  lines.push(`- **Priority:** ${TASK_PRIORITY_LABELS[task.priority] ?? task.priority}`);

  const dueDate = toDateInputValue(task.dueDate);
  if (dueDate) {
    lines.push(`- **Due Date:** ${dueDate}`);
  }

  const formattedTags = formatTags(task.tags);
  if (formattedTags) {
    lines.push(`- **Tags:** ${formattedTags}`);
  }

  const description = task.description?.trim();
  if (description) {
    lines.push("", description);
  }

  return lines.join("\n");
}

function formatNoteBlock(note: Note, headingLevel: 1 | 3): string {
  const prefix = "#".repeat(headingLevel);
  const title = sanitizeInlineText(note.title) || "Untitled Note";
  const lines: string[] = [`${prefix} ${title}`, ""];

  lines.push(`- **Category:** ${NOTE_CATEGORY_LABELS[note.category] ?? note.category}`);

  const formattedTags = formatTags(note.tags);
  if (formattedTags) {
    lines.push(`- **Tags:** ${formattedTags}`);
  }

  const content = note.content.trim();
  if (content) {
    lines.push("", content);
  }

  return lines.join("\n");
}

function formatGoalBlock(goal: Goal, headingLevel: 1 | 3): string {
  const prefix = "#".repeat(headingLevel);
  const subPrefix = "#".repeat(headingLevel + 1);
  const title = sanitizeInlineText(goal.title) || "Untitled Goal";
  const lines: string[] = [`${prefix} ${title}`, ""];

  lines.push(`- **Status:** ${GOAL_STATUS_LABELS[goal.status] ?? goal.status}`);
  lines.push(`- **Category:** ${GOAL_CATEGORY_LABELS[goal.category] ?? goal.category}`);

  const targetDate = toDateInputValue(goal.targetDate);
  if (targetDate) {
    lines.push(`- **Target Date:** ${targetDate}`);
  }

  const sortedMilestones = [...goal.milestones].sort((a, b) => a.sortOrder - b.sortOrder);
  if (sortedMilestones.length > 0) {
    const completedCount = sortedMilestones.filter((m) => m.completed).length;
    const pct = Math.round((completedCount / sortedMilestones.length) * 100);
    lines.push(`- **Progress:** ${completedCount}/${sortedMilestones.length} (${pct}%)`);
  }

  const description = goal.description?.trim();
  if (description) {
    lines.push("", description);
  }

  if (sortedMilestones.length > 0) {
    lines.push("", `${subPrefix} Milestones`, "");
    for (const milestone of sortedMilestones) {
      const box = milestone.completed ? "[x]" : "[ ]";
      lines.push(`- ${box} ${sanitizeInlineText(milestone.title)}`);
    }
  }

  return lines.join("\n");
}

export function formatTaskMarkdown(task: Task): string {
  return formatTaskBlock(task, 1);
}

export function formatNoteMarkdown(note: Note): string {
  return formatNoteBlock(note, 1);
}

export function formatGoalMarkdown(goal: Goal): string {
  return formatGoalBlock(goal, 1);
}

export function formatWorkspaceMarkdown(data: WorkspaceExportData): string {
  const sections: string[] = [
    "# Workspace Export",
    "",
    `- **Tasks:** ${data.tasks.length}`,
    `- **Notes:** ${data.notes.length}`,
    `- **Goals:** ${data.goals.length}`,
    "",
    "## Tasks",
    "",
    data.tasks.length > 0
      ? data.tasks.map((task) => formatTaskBlock(task, 3)).join("\n\n---\n\n")
      : "_No tasks._",
    "",
    "## Notes",
    "",
    data.notes.length > 0
      ? data.notes.map((note) => formatNoteBlock(note, 3)).join("\n\n---\n\n")
      : "_No notes._",
    "",
    "## Goals",
    "",
    data.goals.length > 0
      ? data.goals.map((goal) => formatGoalBlock(goal, 3)).join("\n\n---\n\n")
      : "_No goals._",
  ];

  return sections.join("\n");
}

export function formatWorkspaceJson(
  data: WorkspaceExportData,
  exportedAt: string = new Date().toISOString(),
): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt,
      tasks: data.tasks,
      notes: data.notes,
      goals: data.goals,
    },
    null,
    2,
  );
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const safeFilename = sanitizeFilename(filename);
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename;
  anchor.style.display = "none";

  let succeeded = false;
  try {
    document.body.appendChild(anchor);
    anchor.click();
    succeeded = true;
  } finally {
    anchor.remove();
    if (!succeeded) {
      URL.revokeObjectURL(url);
    }
  }
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface PaginatedExportPage<T extends { id: string }> {
  data: T[];
  total: number;
}

export async function fetchAllPages<T extends { id: string }>(
  fetchPage: (params: { limit: number; offset: number }) => Promise<PaginatedExportPage<T>>,
  pageSize = WORKSPACE_LIST_LIMIT,
  maxPages = DEFAULT_MAX_EXPORT_PAGES,
): Promise<T[]> {
  if (!Number.isFinite(pageSize) || pageSize <= 0) {
    throw new RangeError("pageSize must be a positive finite number");
  }
  if (!Number.isFinite(maxPages) || maxPages <= 0) {
    throw new RangeError("maxPages must be a positive finite number");
  }

  const safePageSize = Math.floor(pageSize);
  const safeMaxPages = Math.floor(maxPages);
  if (safePageSize <= 0) {
    throw new RangeError("pageSize must be at least 1");
  }
  if (safeMaxPages <= 0) {
    throw new RangeError("maxPages must be at least 1");
  }

  const collected: T[] = [];
  const seenIds = new Set<string>();
  let offset = 0;

  for (let pageCount = 0; pageCount < safeMaxPages; pageCount++) {
    const page = await fetchPage({ limit: safePageSize, offset });
    if (page.data.length === 0) break;

    for (const item of page.data) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        collected.push(item);
      }
    }

    offset += page.data.length;
    if (offset >= page.total || page.data.length < safePageSize) {
      break;
    }
  }

  return collected;
}
