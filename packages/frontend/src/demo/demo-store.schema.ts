import {
  VALID_GOAL_CATEGORIES,
  VALID_GOAL_STATUSES,
  VALID_NOTE_CATEGORIES,
  VALID_TASK_PRIORITIES,
  VALID_TASK_STATUSES,
} from "../config";
import { isValidIsoDate } from "../lib/date";
import { isNonEmptyString, isPlainObject } from "../lib/utils";
import type { Conversation, Goal, Milestone, Note, Task } from "../types";
import type { DemoMessage, DemoStoreState } from "./seed-data";

const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const MAX_STORE_TASKS = 1000;
export const MAX_STORE_NOTES = 1000;
export const MAX_STORE_GOALS = 1000;
export const MAX_STORE_CONVERSATIONS = 1000;
export const MAX_STORE_MESSAGES = 5000;
export const MAX_MILESTONES_PER_GOAL = 100;
export const MAX_TAGS_PER_ENTITY = 50;

export const MAX_ID_LENGTH = 128;
export const MAX_TITLE_LENGTH = 500;
export const MAX_DESCRIPTION_LENGTH = 10_000;
export const MAX_NOTE_CONTENT_LENGTH = 100_000;
export const MAX_CONVERSATION_SUMMARY_LENGTH = 10_000;
export const MAX_MESSAGE_CONTENT_LENGTH = 100_000;
export const MAX_TAG_LENGTH = 100;

function isBoundedId(value: unknown): value is string {
  return isNonEmptyString(value) && value.length <= MAX_ID_LENGTH;
}

function clampString(value: string, maxLength: number): { value: string; changed: boolean } {
  if (value.length <= maxLength) {
    return { value, changed: false };
  }
  return { value: value.slice(0, maxLength), changed: true };
}

function clampNullableString(
  value: string | null,
  maxLength: number,
): { value: string | null; changed: boolean } {
  if (value === null || value.length <= maxLength) {
    return { value, changed: false };
  }
  return { value: value.slice(0, maxLength), changed: true };
}

export function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(trimmed);
  }
  return normalized;
}

function sanitizeRehydratedTags(rawTags: string[]): { tags: string[]; changed: boolean } {
  const seen = new Set<string>();
  const bounded: string[] = [];
  for (const raw of rawTags) {
    if (bounded.length >= MAX_TAGS_PER_ENTITY) break;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const clamped =
      trimmed.length > MAX_TAG_LENGTH ? trimmed.slice(0, MAX_TAG_LENGTH).trim() : trimmed;
    if (!clamped) continue;
    const key = clamped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    bounded.push(clamped);
  }
  return { tags: bounded, changed: tagsChanged(rawTags, bounded) };
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && isValidIsoDate(value);
}

export function isValidTask(value: unknown): value is Task {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    isNonEmptyString(value.title) &&
    (value.description === null || typeof value.description === "string") &&
    typeof value.status === "string" &&
    VALID_TASK_STATUSES.has(value.status) &&
    typeof value.priority === "string" &&
    VALID_TASK_PRIORITIES.has(value.priority) &&
    (value.dueDate === null || isValidIsoTimestamp(value.dueDate)) &&
    Array.isArray(value.tags) &&
    value.tags.every((t) => typeof t === "string") &&
    isValidIsoTimestamp(value.createdAt) &&
    isValidIsoTimestamp(value.updatedAt)
  );
}

export function isValidNote(value: unknown): value is Note {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    isNonEmptyString(value.title) &&
    typeof value.content === "string" &&
    typeof value.category === "string" &&
    VALID_NOTE_CATEGORIES.has(value.category) &&
    Array.isArray(value.tags) &&
    value.tags.every((t) => typeof t === "string") &&
    isValidIsoTimestamp(value.createdAt) &&
    isValidIsoTimestamp(value.updatedAt)
  );
}

export function isValidMilestone(value: unknown): value is Milestone {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    isBoundedId(value.goalId) &&
    isNonEmptyString(value.title) &&
    typeof value.completed === "boolean" &&
    typeof value.sortOrder === "number" &&
    Number.isFinite(value.sortOrder) &&
    isValidIsoTimestamp(value.createdAt)
  );
}

export function isValidGoalBase(
  value: unknown,
): value is Omit<Goal, "milestones"> & { milestones: unknown[] } {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    isNonEmptyString(value.title) &&
    (value.description === null || typeof value.description === "string") &&
    typeof value.status === "string" &&
    VALID_GOAL_STATUSES.has(value.status) &&
    typeof value.category === "string" &&
    VALID_GOAL_CATEGORIES.has(value.category) &&
    (value.targetDate === null || isValidIsoTimestamp(value.targetDate)) &&
    Array.isArray(value.milestones) &&
    isValidIsoTimestamp(value.createdAt) &&
    isValidIsoTimestamp(value.updatedAt)
  );
}

export function isValidConversation(value: unknown): value is Conversation {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    (value.title === null || typeof value.title === "string") &&
    (value.summary === null || typeof value.summary === "string") &&
    isValidIsoTimestamp(value.createdAt) &&
    isValidIsoTimestamp(value.updatedAt)
  );
}

export function isValidMessage(value: unknown): value is DemoMessage {
  if (!isPlainObject(value)) return false;
  return (
    isBoundedId(value.id) &&
    isBoundedId(value.conversationId) &&
    (value.role === "user" || value.role === "model") &&
    typeof value.content === "string" &&
    isValidIsoTimestamp(value.createdAt)
  );
}

function tagsChanged(original: readonly string[], normalized: readonly string[]): boolean {
  if (original.length !== normalized.length) return true;
  for (let i = 0; i < original.length; i++) {
    if (original[i] !== normalized[i]) return true;
  }
  return false;
}

export function sanitizeStoreState(raw: unknown): {
  state: DemoStoreState | null;
  hadChanges: boolean;
} {
  if (!isPlainObject(raw)) {
    return { state: null, hadChanges: true };
  }
  const candidate = raw as Partial<DemoStoreState>;
  if (
    candidate.version !== 1 ||
    !Array.isArray(candidate.tasks) ||
    !Array.isArray(candidate.notes) ||
    !Array.isArray(candidate.goals) ||
    !Array.isArray(candidate.conversations) ||
    !isPlainObject(candidate.messages)
  ) {
    return { state: null, hadChanges: true };
  }

  let hadCorruption = false;
  let hadChanges = false;

  const tasks: Task[] = [];
  const seenTaskIds = new Set<string>();
  for (const rawTask of candidate.tasks) {
    if (tasks.length >= MAX_STORE_TASKS) {
      hadChanges = true;
      break;
    }
    if (!isValidTask(rawTask) || seenTaskIds.has(rawTask.id)) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const title = clampString(rawTask.title, MAX_TITLE_LENGTH);
    if (!title.value.trim()) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const description = clampNullableString(rawTask.description, MAX_DESCRIPTION_LENGTH);
    const { tags, changed: tagsUpdated } = sanitizeRehydratedTags(rawTask.tags);
    if (title.changed || description.changed || tagsUpdated) {
      hadChanges = true;
    }
    seenTaskIds.add(rawTask.id);
    tasks.push({
      ...rawTask,
      title: title.value,
      description: description.value,
      tags,
    });
  }

  const notes: Note[] = [];
  const seenNoteIds = new Set<string>();
  for (const rawNote of candidate.notes) {
    if (notes.length >= MAX_STORE_NOTES) {
      hadChanges = true;
      break;
    }
    if (!isValidNote(rawNote) || seenNoteIds.has(rawNote.id)) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const title = clampString(rawNote.title, MAX_TITLE_LENGTH);
    if (!title.value.trim()) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const content = clampString(rawNote.content, MAX_NOTE_CONTENT_LENGTH);
    const { tags, changed: tagsUpdated } = sanitizeRehydratedTags(rawNote.tags);
    if (title.changed || content.changed || tagsUpdated) {
      hadChanges = true;
    }
    seenNoteIds.add(rawNote.id);
    notes.push({
      ...rawNote,
      title: title.value,
      content: content.value,
      tags,
    });
  }

  const goals: Goal[] = [];
  const seenGoalIds = new Set<string>();
  for (const rawGoal of candidate.goals) {
    if (goals.length >= MAX_STORE_GOALS) {
      hadChanges = true;
      break;
    }
    if (!isValidGoalBase(rawGoal) || seenGoalIds.has(rawGoal.id)) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const title = clampString(rawGoal.title, MAX_TITLE_LENGTH);
    if (!title.value.trim()) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const description = clampNullableString(rawGoal.description, MAX_DESCRIPTION_LENGTH);
    if (title.changed || description.changed) {
      hadChanges = true;
    }
    seenGoalIds.add(rawGoal.id);
    const milestones: Milestone[] = [];
    const seenMilestoneIds = new Set<string>();
    for (const rawMilestone of rawGoal.milestones) {
      if (milestones.length >= MAX_MILESTONES_PER_GOAL) {
        hadChanges = true;
        break;
      }
      if (
        !isValidMilestone(rawMilestone) ||
        rawMilestone.goalId !== rawGoal.id ||
        seenMilestoneIds.has(rawMilestone.id)
      ) {
        hadCorruption = true;
        hadChanges = true;
        continue;
      }
      const milestoneTitle = clampString(rawMilestone.title, MAX_TITLE_LENGTH);
      if (!milestoneTitle.value.trim()) {
        hadCorruption = true;
        hadChanges = true;
        continue;
      }
      if (milestoneTitle.changed) {
        hadChanges = true;
      }
      seenMilestoneIds.add(rawMilestone.id);
      milestones.push({ ...rawMilestone, title: milestoneTitle.value });
    }
    goals.push({
      ...rawGoal,
      title: title.value,
      description: description.value,
      milestones,
    });
  }

  const conversations: Conversation[] = [];
  const seenConvIds = new Set<string>();
  for (const rawConv of candidate.conversations) {
    if (conversations.length >= MAX_STORE_CONVERSATIONS) {
      hadChanges = true;
      break;
    }
    if (
      !isValidConversation(rawConv) ||
      FORBIDDEN_RECORD_KEYS.has(rawConv.id) ||
      seenConvIds.has(rawConv.id)
    ) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const title = clampNullableString(rawConv.title, MAX_TITLE_LENGTH);
    const summary = clampNullableString(rawConv.summary, MAX_CONVERSATION_SUMMARY_LENGTH);
    if (title.changed || summary.changed) {
      hadChanges = true;
    }
    seenConvIds.add(rawConv.id);
    conversations.push({
      ...rawConv,
      title: title.value,
      summary: summary.value,
    });
  }

  const messages: Record<string, DemoMessage[]> = {};
  let totalMessages = 0;
  for (const convKey of Object.keys(candidate.messages)) {
    if (FORBIDDEN_RECORD_KEYS.has(convKey) || !convKey.trim() || !seenConvIds.has(convKey)) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const rawList = candidate.messages[convKey];
    if (!Array.isArray(rawList)) {
      hadCorruption = true;
      hadChanges = true;
      continue;
    }
    const validMessages: DemoMessage[] = [];
    const seenMsgIds = new Set<string>();
    for (const rawMsg of rawList) {
      if (totalMessages >= MAX_STORE_MESSAGES) {
        hadChanges = true;
        break;
      }
      if (
        !isValidMessage(rawMsg) ||
        rawMsg.conversationId !== convKey ||
        seenMsgIds.has(rawMsg.id)
      ) {
        hadCorruption = true;
        hadChanges = true;
        continue;
      }
      const content = clampString(rawMsg.content, MAX_MESSAGE_CONTENT_LENGTH);
      if (content.changed) {
        hadChanges = true;
      }
      seenMsgIds.add(rawMsg.id);
      validMessages.push({ ...rawMsg, content: content.value });
      totalMessages += 1;
    }
    messages[convKey] = validMessages;
  }

  for (const conv of conversations) {
    if (!Object.prototype.hasOwnProperty.call(messages, conv.id)) {
      messages[conv.id] = [];
    }
  }

  const totalSalvaged = tasks.length + notes.length + goals.length + conversations.length;
  if (hadCorruption && totalSalvaged === 0) {
    return { state: null, hadChanges: true };
  }

  return {
    state: {
      version: 1,
      tasks,
      notes,
      goals,
      conversations,
      messages,
    },
    hadChanges,
  };
}
