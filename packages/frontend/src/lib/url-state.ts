import { VALID_GOAL_CATEGORIES, VALID_NOTE_CATEGORIES, VALID_TASK_PRIORITIES } from "../config";
import type { GoalCategory, NoteCategory, TaskPriority } from "../types";

export type SortOrder = "asc" | "desc";
export type TaskSortField = "updatedAt" | "createdAt" | "title" | "priority" | "dueDate";
export type NoteSortField = "updatedAt" | "createdAt" | "title";
export type GoalSortField = "updatedAt" | "createdAt" | "title" | "targetDate";

const VALID_SORT_ORDERS = new Set<string>(["asc", "desc"]);
const VALID_TASK_SORTS = new Set<string>([
  "updatedAt",
  "createdAt",
  "title",
  "priority",
  "dueDate",
]);
const VALID_NOTE_SORTS = new Set<string>(["updatedAt", "createdAt", "title"]);
const VALID_GOAL_SORTS = new Set<string>(["updatedAt", "createdAt", "title", "targetDate"]);
const ASCENDING_DEFAULT_FIELDS = new Set<string>(["title", "dueDate", "targetDate"]);

export const MAX_URL_QUERY_LENGTH = 500;
export const MAX_URL_TAG_LENGTH = 100;

const ALLOWED_TASKS_PARAMS = new Set<string>([
  "q",
  "priority",
  "tag",
  "overdue",
  "sort",
  "order",
  "demo",
]);
const ALLOWED_NOTES_PARAMS = new Set<string>(["q", "category", "tag", "sort", "order", "demo"]);
const ALLOWED_GOALS_PARAMS = new Set<string>(["q", "category", "sort", "order", "demo"]);

export interface TasksUrlState {
  q: string;
  priority?: TaskPriority;
  tag?: string;
  overdue: boolean;
  sort?: TaskSortField;
  order: SortOrder;
}

export interface NotesUrlState {
  q: string;
  category?: NoteCategory;
  tag?: string;
  sort?: NoteSortField;
  order: SortOrder;
}

export interface GoalsUrlState {
  q: string;
  category?: GoalCategory;
  sort?: GoalSortField;
  order: SortOrder;
}

export interface ParsedUrlState<T> {
  state: T;
  hadInvalidParams: boolean;
}

export function defaultSortOrderForField(field: string | undefined): SortOrder {
  if (field && ASCENDING_DEFAULT_FIELDS.has(field)) {
    return "asc";
  }
  return "desc";
}

function toSearchParams(input: URLSearchParams | string): URLSearchParams {
  return typeof input === "string" ? new URLSearchParams(input) : input;
}

function parseEnumParam<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: ReadonlySet<string>,
): { value: T | undefined; invalid: boolean } {
  const raw = params.get(key);
  if (raw === null) return { value: undefined, invalid: false };
  if (allowed.has(raw)) return { value: raw as T, invalid: false };
  return { value: undefined, invalid: true };
}

function stripControlCharacters(value: string): string {
  let result = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) continue;
    result += value[i];
  }
  return result;
}

function hasUnknownParams(params: URLSearchParams, allowed: ReadonlySet<string>): boolean {
  for (const key of params.keys()) {
    if (!allowed.has(key)) {
      return true;
    }
  }
  return false;
}

function sanitizeQueryValue(raw: string): string {
  const cleaned = stripControlCharacters(raw);
  const clamped =
    cleaned.length > MAX_URL_QUERY_LENGTH ? cleaned.slice(0, MAX_URL_QUERY_LENGTH) : cleaned;
  return clamped.trim().length === 0 ? "" : clamped;
}

function sanitizeTagValue(raw: string): string | undefined {
  const trimmed = stripControlCharacters(raw).trim();
  if (!trimmed) return undefined;
  const clamped =
    trimmed.length > MAX_URL_TAG_LENGTH ? trimmed.slice(0, MAX_URL_TAG_LENGTH).trim() : trimmed;
  return clamped || undefined;
}

function parseQueryParam(params: URLSearchParams): { value: string; invalid: boolean } {
  const raw = params.get("q");
  if (raw === null) return { value: "", invalid: false };
  const sanitized = sanitizeQueryValue(raw);
  if (sanitized.length === 0) return { value: "", invalid: true };
  return { value: sanitized, invalid: sanitized !== raw };
}

function parseTagParam(params: URLSearchParams): { value: string | undefined; invalid: boolean } {
  const raw = params.get("tag");
  if (raw === null) return { value: undefined, invalid: false };
  const sanitized = sanitizeTagValue(raw);
  if (!sanitized) return { value: undefined, invalid: true };
  return { value: sanitized, invalid: sanitized !== raw };
}

function parseSortAndOrder<T extends string>(
  params: URLSearchParams,
  allowedSorts: ReadonlySet<string>,
): { sort: T | undefined; order: SortOrder; invalid: boolean } {
  const parsedSort = parseEnumParam<T>(params, "sort", allowedSorts);
  const rawOrder = params.get("order");

  if (!parsedSort.value) {
    return {
      sort: undefined,
      order: "desc",
      invalid: parsedSort.invalid || rawOrder !== null,
    };
  }

  if (rawOrder === null) {
    return {
      sort: parsedSort.value,
      order: defaultSortOrderForField(parsedSort.value),
      invalid: parsedSort.invalid,
    };
  }

  if (VALID_SORT_ORDERS.has(rawOrder)) {
    return {
      sort: parsedSort.value,
      order: rawOrder as SortOrder,
      invalid: parsedSort.invalid,
    };
  }

  return {
    sort: parsedSort.value,
    order: defaultSortOrderForField(parsedSort.value),
    invalid: true,
  };
}

function createPreservedParams(currentParams?: URLSearchParams | string): URLSearchParams {
  const next = new URLSearchParams();
  if (currentParams) {
    const existing = toSearchParams(currentParams);
    if (existing.get("demo") === "true") {
      next.set("demo", "true");
    }
  }
  return next;
}

export function parseTasksUrlState(input: URLSearchParams | string): ParsedUrlState<TasksUrlState> {
  const params = toSearchParams(input);
  const q = parseQueryParam(params);
  const priority = parseEnumParam<TaskPriority>(params, "priority", VALID_TASK_PRIORITIES);
  const tag = parseTagParam(params);
  const rawOverdue = params.get("overdue");
  const overdue = rawOverdue === "1";
  const overdueInvalid = rawOverdue !== null && rawOverdue !== "1";
  const sortOrder = parseSortAndOrder<TaskSortField>(params, VALID_TASK_SORTS);
  const unknownParams = hasUnknownParams(params, ALLOWED_TASKS_PARAMS);

  return {
    state: {
      q: q.value,
      priority: priority.value,
      tag: tag.value,
      overdue,
      sort: sortOrder.sort,
      order: sortOrder.order,
    },
    hadInvalidParams:
      q.invalid ||
      priority.invalid ||
      tag.invalid ||
      overdueInvalid ||
      sortOrder.invalid ||
      unknownParams,
  };
}

export function serializeTasksUrlState(
  state: TasksUrlState,
  currentParams?: URLSearchParams | string,
): URLSearchParams {
  const next = createPreservedParams(currentParams);
  const cleanQ = sanitizeQueryValue(state.q);
  if (cleanQ) next.set("q", cleanQ);
  if (state.priority && VALID_TASK_PRIORITIES.has(state.priority)) {
    next.set("priority", state.priority);
  }
  const cleanTag = state.tag ? sanitizeTagValue(state.tag) : undefined;
  if (cleanTag) next.set("tag", cleanTag);
  if (state.overdue) next.set("overdue", "1");
  if (state.sort && VALID_TASK_SORTS.has(state.sort)) {
    next.set("sort", state.sort);
    next.set(
      "order",
      VALID_SORT_ORDERS.has(state.order) ? state.order : defaultSortOrderForField(state.sort),
    );
  }
  return next;
}

export function parseNotesUrlState(input: URLSearchParams | string): ParsedUrlState<NotesUrlState> {
  const params = toSearchParams(input);
  const q = parseQueryParam(params);
  const category = parseEnumParam<NoteCategory>(params, "category", VALID_NOTE_CATEGORIES);
  const tag = parseTagParam(params);
  const sortOrder = parseSortAndOrder<NoteSortField>(params, VALID_NOTE_SORTS);
  const unknownParams = hasUnknownParams(params, ALLOWED_NOTES_PARAMS);

  return {
    state: {
      q: q.value,
      category: category.value,
      tag: tag.value,
      sort: sortOrder.sort,
      order: sortOrder.order,
    },
    hadInvalidParams:
      q.invalid || category.invalid || tag.invalid || sortOrder.invalid || unknownParams,
  };
}

export function serializeNotesUrlState(
  state: NotesUrlState,
  currentParams?: URLSearchParams | string,
): URLSearchParams {
  const next = createPreservedParams(currentParams);
  const cleanQ = sanitizeQueryValue(state.q);
  if (cleanQ) next.set("q", cleanQ);
  if (state.category && VALID_NOTE_CATEGORIES.has(state.category)) {
    next.set("category", state.category);
  }
  const cleanTag = state.tag ? sanitizeTagValue(state.tag) : undefined;
  if (cleanTag) next.set("tag", cleanTag);
  if (state.sort && VALID_NOTE_SORTS.has(state.sort)) {
    next.set("sort", state.sort);
    next.set(
      "order",
      VALID_SORT_ORDERS.has(state.order) ? state.order : defaultSortOrderForField(state.sort),
    );
  }
  return next;
}

export function parseGoalsUrlState(input: URLSearchParams | string): ParsedUrlState<GoalsUrlState> {
  const params = toSearchParams(input);
  const q = parseQueryParam(params);
  const category = parseEnumParam<GoalCategory>(params, "category", VALID_GOAL_CATEGORIES);
  const sortOrder = parseSortAndOrder<GoalSortField>(params, VALID_GOAL_SORTS);
  const unknownParams = hasUnknownParams(params, ALLOWED_GOALS_PARAMS);

  return {
    state: {
      q: q.value,
      category: category.value,
      sort: sortOrder.sort,
      order: sortOrder.order,
    },
    hadInvalidParams: q.invalid || category.invalid || sortOrder.invalid || unknownParams,
  };
}

export function serializeGoalsUrlState(
  state: GoalsUrlState,
  currentParams?: URLSearchParams | string,
): URLSearchParams {
  const next = createPreservedParams(currentParams);
  const cleanQ = sanitizeQueryValue(state.q);
  if (cleanQ) next.set("q", cleanQ);
  if (state.category && VALID_GOAL_CATEGORIES.has(state.category)) {
    next.set("category", state.category);
  }
  if (state.sort && VALID_GOAL_SORTS.has(state.sort)) {
    next.set("sort", state.sort);
    next.set(
      "order",
      VALID_SORT_ORDERS.has(state.order) ? state.order : defaultSortOrderForField(state.sort),
    );
  }
  return next;
}

/**
 * Append `?demo=true` to a route target whenever the current URL activated demo mode
 * via `?demo=true`, preserving any existing query parameters or hash fragments on `pathname`.
 */
export function withPreservedDemoParam(pathname: string, currentSearch: string): string {
  const currentParams = new URLSearchParams(currentSearch);
  if (currentParams.get("demo") !== "true") {
    return pathname;
  }

  const hashIdx = pathname.indexOf("#");
  const withoutHash = hashIdx >= 0 ? pathname.slice(0, hashIdx) : pathname;
  const hash = hashIdx >= 0 ? pathname.slice(hashIdx) : "";

  const queryIdx = withoutHash.indexOf("?");
  const basePath = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const targetParams = new URLSearchParams(queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : "");
  targetParams.set("demo", "true");

  return `${basePath}?${targetParams.toString()}${hash}`;
}
