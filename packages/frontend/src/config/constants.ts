import type { GoalCategory, GoalStatus, NoteCategory, TaskPriority, TaskStatus } from "../types";

export const APP_NAME = "Agent CRUD";

export const WORKSPACE_LIST_LIMIT = 100;

export const ROUTES = {
  CHAT: "/chat",
  TASKS: "/tasks",
  NOTES: "/notes",
  GOALS: "/goals",
} as const;

export const WORKSPACE_NAV_ITEMS = [
  { id: "chat", label: "Chat", path: ROUTES.CHAT },
  { id: "tasks", label: "Tasks", path: ROUTES.TASKS },
  { id: "notes", label: "Notes", path: ROUTES.NOTES },
  { id: "goals", label: "Goals", path: ROUTES.GOALS },
] as const;

export type WorkspaceNavItem = (typeof WORKSPACE_NAV_ITEMS)[number];
export type WorkspaceNavId = WorkspaceNavItem["id"];

function buildValueSet<T extends string>(
  options: ReadonlyArray<{ readonly value: T }>,
): ReadonlySet<string> {
  return new Set(options.map((opt) => opt.value));
}

function buildLabelMap<T extends string>(
  options: ReadonlyArray<{ readonly value: T; readonly label: string }>,
): Record<T, string> {
  return Object.fromEntries(options.map((opt) => [opt.value, opt.label])) as Record<T, string>;
}

export const TASK_STATUSES: Record<Uppercase<TaskStatus>, TaskStatus> = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
} as const;

export const TASK_STATUS_OPTIONS = [
  { value: TASK_STATUSES.PENDING, label: "Pending" },
  { value: TASK_STATUSES.IN_PROGRESS, label: "In Progress" },
  { value: TASK_STATUSES.COMPLETED, label: "Completed" },
] as const;

export const VALID_TASK_STATUSES: ReadonlySet<string> = buildValueSet(TASK_STATUS_OPTIONS);
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = buildLabelMap(TASK_STATUS_OPTIONS);

export const TASK_PRIORITIES: Record<Uppercase<TaskPriority>, TaskPriority> = {
  LOW: "low",
  NORMAL: "normal",
  HIGH: "high",
} as const;

export const TASK_PRIORITY_OPTIONS = [
  { value: TASK_PRIORITIES.LOW, label: "Low" },
  { value: TASK_PRIORITIES.NORMAL, label: "Normal" },
  { value: TASK_PRIORITIES.HIGH, label: "High" },
] as const;

export const VALID_TASK_PRIORITIES: ReadonlySet<string> = buildValueSet(TASK_PRIORITY_OPTIONS);
export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> =
  buildLabelMap(TASK_PRIORITY_OPTIONS);

export const NOTE_CATEGORIES: Record<Uppercase<NoteCategory>, NoteCategory> = {
  GENERAL: "general",
  IDEA: "idea",
  REFERENCE: "reference",
  MEETING: "meeting",
  PERSONAL: "personal",
} as const;

export const NOTE_CATEGORY_OPTIONS = [
  { value: NOTE_CATEGORIES.GENERAL, label: "General" },
  { value: NOTE_CATEGORIES.IDEA, label: "Idea" },
  { value: NOTE_CATEGORIES.REFERENCE, label: "Reference" },
  { value: NOTE_CATEGORIES.MEETING, label: "Meeting" },
  { value: NOTE_CATEGORIES.PERSONAL, label: "Personal" },
] as const;

export const VALID_NOTE_CATEGORIES: ReadonlySet<string> = buildValueSet(NOTE_CATEGORY_OPTIONS);
export const NOTE_CATEGORY_LABELS: Record<NoteCategory, string> =
  buildLabelMap(NOTE_CATEGORY_OPTIONS);

export const GOAL_STATUSES: Record<Uppercase<GoalStatus>, GoalStatus> = {
  ACTIVE: "active",
  COMPLETED: "completed",
  ABANDONED: "abandoned",
} as const;

export const GOAL_STATUS_OPTIONS = [
  { value: GOAL_STATUSES.ACTIVE, label: "Active" },
  { value: GOAL_STATUSES.COMPLETED, label: "Completed" },
  { value: GOAL_STATUSES.ABANDONED, label: "Abandoned" },
] as const;

export const VALID_GOAL_STATUSES: ReadonlySet<string> = buildValueSet(GOAL_STATUS_OPTIONS);
export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = buildLabelMap(GOAL_STATUS_OPTIONS);

export const GOAL_CATEGORIES: Record<Uppercase<GoalCategory>, GoalCategory> = {
  FITNESS: "fitness",
  NUTRITION: "nutrition",
  MINDFULNESS: "mindfulness",
  SLEEP: "sleep",
  OTHER: "other",
} as const;

export const GOAL_CATEGORY_OPTIONS = [
  { value: GOAL_CATEGORIES.FITNESS, label: "Fitness" },
  { value: GOAL_CATEGORIES.NUTRITION, label: "Nutrition" },
  { value: GOAL_CATEGORIES.MINDFULNESS, label: "Mindfulness" },
  { value: GOAL_CATEGORIES.SLEEP, label: "Sleep" },
  { value: GOAL_CATEGORIES.OTHER, label: "Other" },
] as const;

export const VALID_GOAL_CATEGORIES: ReadonlySet<string> = buildValueSet(GOAL_CATEGORY_OPTIONS);
export const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> =
  buildLabelMap(GOAL_CATEGORY_OPTIONS);
