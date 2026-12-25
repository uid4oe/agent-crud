import { AUTO_DEMO_CONVERSATION_TITLE, AUTO_DEMO_ENTITY_TITLES } from "../config/demo-prompts";
import { isValidIsoDate } from "../lib/date";
import { stripCardTags } from "../lib/message-parser";
import { createUuid } from "../lib/utils";
import type {
  Conversation,
  Goal,
  GoalCategory,
  GoalStatus,
  Milestone,
  Note,
  NoteCategory,
  Task,
  TaskPriority,
  TaskStatus,
} from "../types";
import { normalizeTags, sanitizeStoreState } from "./demo-store.schema";
import { createSeedState, type DemoMessage, type DemoStoreState } from "./seed-data";

export const DEMO_STORAGE_KEY = "agent-crud:demo:v2";

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 3,
  normal: 2,
  low: 1,
};

export interface ListTasksInput {
  status?: TaskStatus;
  priority?: TaskPriority;
  tag?: string;
  limit?: number;
  offset?: number;
  sortBy?: "updatedAt" | "createdAt" | "title" | "priority" | "dueDate";
  sortOrder?: "asc" | "desc";
}

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  tags?: string[];
}

export interface UpdateTaskInput {
  id: string;
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  tags?: string[];
}

export interface ListNotesInput {
  category?: NoteCategory;
  tag?: string;
  limit?: number;
  offset?: number;
  sortBy?: "updatedAt" | "createdAt" | "title";
  sortOrder?: "asc" | "desc";
}

export interface CreateNoteInput {
  title: string;
  content: string;
  category?: NoteCategory;
  tags?: string[];
}

export interface UpdateNoteInput {
  id: string;
  title?: string;
  content?: string;
  category?: NoteCategory;
  tags?: string[];
}

export interface MilestoneInput {
  id?: string;
  title: string;
  completed?: boolean;
  sortOrder?: number;
}

export interface ListGoalsInput {
  status?: GoalStatus;
  category?: GoalCategory;
  limit?: number;
  offset?: number;
  sortBy?: "updatedAt" | "createdAt" | "title" | "targetDate";
  sortOrder?: "asc" | "desc";
}

export interface CreateGoalInput {
  title: string;
  description?: string | null;
  status?: GoalStatus;
  category?: GoalCategory;
  targetDate?: string | null;
  milestones?: MilestoneInput[];
}

export interface UpdateGoalInput {
  id: string;
  title?: string;
  description?: string | null;
  status?: GoalStatus;
  category?: GoalCategory;
  targetDate?: string | null;
  milestones?: MilestoneInput[];
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getBrowserStorage(): StorageAdapter | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    // Probe read access only so existing saved data still loads when storage quota is full
    storage.getItem(DEMO_STORAGE_KEY);
    return storage;
  } catch {
    return null;
  }
}

function cloneTask(task: Task): Task {
  return { ...task, tags: [...task.tags] };
}

function cloneNote(note: Note): Note {
  return { ...note, tags: [...note.tags] };
}

function cloneGoal(goal: Goal): Goal {
  return {
    ...goal,
    milestones: goal.milestones.map((m) => ({ ...m })),
  };
}

function cloneConversation(conv: Conversation): Conversation {
  return { ...conv };
}

function cloneMessage(msg: DemoMessage): DemoMessage {
  return { ...msg };
}

function normalizeDateInput(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!isValidIsoDate(trimmed)) {
    throw new Error(
      "Invalid date: expected ISO 8601 date string (YYYY-MM-DD or full ISO timestamp)",
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  return trimmed;
}

function compareText(a: string, b: string, direction: number): number {
  return a.localeCompare(b, undefined, { sensitivity: "base" }) * direction;
}

function compareTimestamp(a: string, b: string, direction: number): number {
  return (new Date(a).getTime() - new Date(b).getTime()) * direction;
}

function compareNullableDate(a: string | null, b: string | null, direction: number): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return compareTimestamp(a, b, direction);
}

function filterByTag<T extends { tags: string[] }>(items: T[], tag: string | undefined): T[] {
  const targetTag = tag?.trim().toLowerCase();
  if (!targetTag) return items;
  return items.filter((item) => item.tags.some((t) => t.trim().toLowerCase() === targetTag));
}

function paginateItems<T>(
  items: T[],
  limit = 50,
  offset = 0,
): { data: T[]; total: number; limit: number; offset: number } {
  return {
    data: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
  };
}

export interface CreateDemoStoreOptions {
  storage?: StorageAdapter | null;
  storageKey?: string;
  now?: () => Date;
}

export class DemoStore {
  private state: DemoStoreState;
  private readonly storage: StorageAdapter | null;
  private readonly storageKey: string;
  private readonly now: () => Date;
  private readonly resetListeners = new Set<() => void>();
  private readonly externalSyncListeners = new Set<() => void>();
  private readonly storageErrorListeners = new Set<(error: Error) => void>();
  private readonly conversationDeletedListeners = new Set<(conversationId: string) => void>();
  private storageListenerAttached = false;

  constructor(options: CreateDemoStoreOptions = {}) {
    this.storage = options.storage !== undefined ? options.storage : getBrowserStorage();
    this.storageKey = options.storageKey ?? DEMO_STORAGE_KEY;
    this.now = options.now ?? (() => new Date());
    this.state = this.loadInitialState();

    if (
      typeof window !== "undefined" &&
      typeof window.addEventListener === "function" &&
      this.storage !== null &&
      this.storage === window.localStorage
    ) {
      window.addEventListener("storage", this.handleStorageEvent);
      this.storageListenerAttached = true;
    }
  }

  private readonly handleStorageEvent = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== this.storageKey) return;
    if (event.storageArea && event.storageArea !== this.storage) return;

    const prevConvIds = new Set(this.state.conversations.map((c) => c.id));
    let updated = false;

    if (event.newValue === null) {
      this.state = createSeedState(this.now());
      updated = true;
    } else {
      try {
        const parsed = JSON.parse(event.newValue) as unknown;
        const { state: salvaged } = sanitizeStoreState(parsed);
        if (salvaged) {
          this.state = salvaged;
          updated = true;
        }
      } catch {
        return;
      }
    }

    if (!updated) return;

    const nextConvIds = new Set(this.state.conversations.map((c) => c.id));
    for (const prevId of prevConvIds) {
      if (!nextConvIds.has(prevId)) {
        this.notifyListeners(this.conversationDeletedListeners, prevId);
      }
    }
    this.notifyListeners(this.externalSyncListeners);
  };

  dispose(): void {
    if (
      this.storageListenerAttached &&
      typeof window !== "undefined" &&
      typeof window.removeEventListener === "function"
    ) {
      window.removeEventListener("storage", this.handleStorageEvent);
      this.storageListenerAttached = false;
    }
  }

  private loadInitialState(): DemoStoreState {
    if (this.storage) {
      try {
        const serialized = this.storage.getItem(this.storageKey);
        if (serialized) {
          const parsed = JSON.parse(serialized) as unknown;
          const { state: salvaged, hadChanges } = sanitizeStoreState(parsed);
          if (salvaged) {
            if (hadChanges) {
              this.persistState(salvaged);
            }
            return salvaged;
          }
        }
      } catch {
        // Fall through to fresh seed state
      }
    }
    const fresh = createSeedState(this.now());
    this.persistState(fresh);
    return fresh;
  }

  private notifyListeners<Args extends unknown[]>(
    listeners: Set<(...args: Args) => void>,
    ...args: Args
  ): void {
    for (const listener of [...listeners]) {
      try {
        listener(...args);
      } catch {
        // Isolate listener failures so every subscriber is still notified
      }
    }
  }

  private persistState(state: DemoStoreState): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(state));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.notifyListeners(this.storageErrorListeners, error);
    }
  }

  private save(): void {
    this.persistState(this.state);
  }

  private deleteEntity<K extends "tasks" | "notes" | "goals">(
    key: K,
    id: string,
  ): { success: boolean } {
    const current = this.state[key];
    const next = current.filter((item) => item.id !== id);
    const success = next.length < current.length;
    if (success) {
      this.state[key] = next as DemoStoreState[K];
      this.save();
    }
    return { success };
  }

  private bulkDeleteEntities<K extends "tasks" | "notes" | "goals">(
    key: K,
    ids: string[],
  ): { count: number } {
    const idSet = new Set(ids);
    const current = this.state[key];
    const next = current.filter((item) => !idSet.has(item.id));
    const count = current.length - next.length;
    if (count > 0) {
      this.state[key] = next as DemoStoreState[K];
      this.save();
    }
    return { count };
  }

  subscribeReset(listener: () => void): () => void {
    this.resetListeners.add(listener);
    return () => {
      this.resetListeners.delete(listener);
    };
  }

  subscribeExternalSync(listener: () => void): () => void {
    this.externalSyncListeners.add(listener);
    return () => {
      this.externalSyncListeners.delete(listener);
    };
  }

  subscribeStorageError(listener: (error: Error) => void): () => void {
    this.storageErrorListeners.add(listener);
    return () => {
      this.storageErrorListeners.delete(listener);
    };
  }

  subscribeConversationDeleted(listener: (conversationId: string) => void): () => void {
    this.conversationDeletedListeners.add(listener);
    return () => {
      this.conversationDeletedListeners.delete(listener);
    };
  }

  reset(): void {
    this.state = createSeedState(this.now());
    this.save();
    this.notifyListeners(this.resetListeners);
  }

  /**
   * Remove entities and conversations created by any previous Auto Demo run so
   * replaying Auto Demo is strictly idempotent and never duplicates items.
   * User-authored entities and conversations outside the Auto Demo story stay intact.
   */
  prepareAutoDemoRun(): void {
    const demoTaskTitles = new Set(AUTO_DEMO_ENTITY_TITLES.tasks.map((t) => t.toLowerCase()));
    const demoNoteTitles = new Set(AUTO_DEMO_ENTITY_TITLES.notes.map((t) => t.toLowerCase()));
    const demoGoalTitles = new Set(AUTO_DEMO_ENTITY_TITLES.goals.map((t) => t.toLowerCase()));
    const demoConvTitle = AUTO_DEMO_CONVERSATION_TITLE.toLowerCase();

    this.state.tasks = this.state.tasks.filter((t) => !demoTaskTitles.has(t.title.toLowerCase()));
    this.state.notes = this.state.notes.filter((n) => !demoNoteTitles.has(n.title.toLowerCase()));
    this.state.goals = this.state.goals.filter((g) => !demoGoalTitles.has(g.title.toLowerCase()));

    const removedConvIds = new Set<string>();
    this.state.conversations = this.state.conversations.filter((conv) => {
      const normalized = (conv.title ?? "").trim().toLowerCase();
      if (normalized === demoConvTitle) {
        removedConvIds.add(conv.id);
        return false;
      }
      return true;
    });

    for (const id of removedConvIds) {
      delete this.state.messages[id];
    }

    this.save();
  }

  // ==================== Tasks ====================

  listTasks(input?: ListTasksInput): {
    data: Task[];
    total: number;
    limit: number;
    offset: number;
  } {
    let items = this.state.tasks.map(cloneTask);

    if (input?.status) {
      items = items.filter((t) => t.status === input.status);
    }
    if (input?.priority) {
      items = items.filter((t) => t.priority === input.priority);
    }
    items = filterByTag(items, input?.tag);

    const sortBy = input?.sortBy ?? "updatedAt";
    const dir = (input?.sortOrder ?? "desc") === "asc" ? 1 : -1;

    items.sort((a, b) => {
      switch (sortBy) {
        case "title":
          return compareText(a.title, b.title, dir);
        case "priority":
          return (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * dir;
        case "dueDate":
          return compareNullableDate(a.dueDate, b.dueDate, dir);
        case "createdAt":
          return compareTimestamp(a.createdAt, b.createdAt, dir);
        default:
          return compareTimestamp(a.updatedAt, b.updatedAt, dir);
      }
    });

    return paginateItems(items, input?.limit, input?.offset);
  }

  getTaskById(id: string): Task | null {
    const task = this.state.tasks.find((t) => t.id === id);
    return task ? cloneTask(task) : null;
  }

  searchTasks(query: string, status?: TaskStatus): Task[] {
    const q = query.trim().toLowerCase();
    return this.state.tasks
      .filter((t) => {
        if (status && t.status !== status) return false;
        return (
          t.title.toLowerCase().includes(q) ||
          (t.description?.toLowerCase().includes(q) ?? false) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .map(cloneTask);
  }

  createTask(input: CreateTaskInput): Task {
    const title = input.title.trim();
    if (!title) {
      throw new Error("Task title is required");
    }
    const timestamp = this.now().toISOString();
    const task: Task = {
      id: createUuid(),
      title,
      description: input.description?.trim() ? input.description.trim() : null,
      status: input.status ?? "pending",
      priority: input.priority ?? "normal",
      dueDate: normalizeDateInput(input.dueDate),
      tags: normalizeTags(input.tags),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state.tasks = [task, ...this.state.tasks];
    this.save();
    return cloneTask(task);
  }

  updateTask(input: UpdateTaskInput): Task {
    const idx = this.state.tasks.findIndex((t) => t.id === input.id);
    if (idx === -1) {
      throw new Error(`Task not found: ${input.id}`);
    }
    const existing = this.state.tasks[idx];
    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (!nextTitle) {
      throw new Error("Task title is required");
    }
    const updated: Task = {
      ...existing,
      title: nextTitle,
      description:
        input.description !== undefined ? input.description?.trim() || null : existing.description,
      status: input.status ?? existing.status,
      priority: input.priority ?? existing.priority,
      dueDate: input.dueDate !== undefined ? normalizeDateInput(input.dueDate) : existing.dueDate,
      tags: input.tags !== undefined ? normalizeTags(input.tags) : [...existing.tags],
      updatedAt: this.now().toISOString(),
    };
    this.state.tasks[idx] = updated;
    this.save();
    return cloneTask(updated);
  }

  deleteTask(id: string): { success: boolean } {
    return this.deleteEntity("tasks", id);
  }

  bulkUpdateTasks(
    ids: string[],
    patch: {
      status?: TaskStatus;
      priority?: TaskPriority;
      dueDate?: string | null;
      tags?: string[];
    },
  ): { count: number } {
    const idSet = new Set(ids);
    const timestamp = this.now().toISOString();
    let count = 0;
    this.state.tasks = this.state.tasks.map((task) => {
      if (!idSet.has(task.id)) return task;
      count++;
      return {
        ...task,
        status: patch.status ?? task.status,
        priority: patch.priority ?? task.priority,
        dueDate: patch.dueDate !== undefined ? normalizeDateInput(patch.dueDate) : task.dueDate,
        tags: patch.tags !== undefined ? normalizeTags(patch.tags) : [...task.tags],
        updatedAt: timestamp,
      };
    });
    if (count > 0) this.save();
    return { count };
  }

  bulkDeleteTasks(ids: string[]): { count: number } {
    return this.bulkDeleteEntities("tasks", ids);
  }

  // ==================== Notes ====================

  listNotes(input?: ListNotesInput): {
    data: Note[];
    total: number;
    limit: number;
    offset: number;
  } {
    let items = this.state.notes.map(cloneNote);

    if (input?.category) {
      items = items.filter((n) => n.category === input.category);
    }
    items = filterByTag(items, input?.tag);

    const sortBy = input?.sortBy ?? "updatedAt";
    const dir = (input?.sortOrder ?? "desc") === "asc" ? 1 : -1;

    items.sort((a, b) => {
      switch (sortBy) {
        case "title":
          return compareText(a.title, b.title, dir);
        case "createdAt":
          return compareTimestamp(a.createdAt, b.createdAt, dir);
        default:
          return compareTimestamp(a.updatedAt, b.updatedAt, dir);
      }
    });

    return paginateItems(items, input?.limit, input?.offset);
  }

  getNoteById(id: string): Note | null {
    const note = this.state.notes.find((n) => n.id === id);
    return note ? cloneNote(note) : null;
  }

  searchNotes(query: string, category?: NoteCategory): Note[] {
    const q = query.trim().toLowerCase();
    return this.state.notes
      .filter((n) => {
        if (category && n.category !== category) return false;
        return (
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .map(cloneNote);
  }

  createNote(input: CreateNoteInput): Note {
    const title = input.title.trim();
    if (!title) {
      throw new Error("Note title is required");
    }
    const timestamp = this.now().toISOString();
    const note: Note = {
      id: createUuid(),
      title,
      content: input.content,
      category: input.category ?? "general",
      tags: normalizeTags(input.tags),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state.notes = [note, ...this.state.notes];
    this.save();
    return cloneNote(note);
  }

  updateNote(input: UpdateNoteInput): Note {
    const idx = this.state.notes.findIndex((n) => n.id === input.id);
    if (idx === -1) {
      throw new Error(`Note not found: ${input.id}`);
    }
    const existing = this.state.notes[idx];
    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (!nextTitle) {
      throw new Error("Note title is required");
    }
    const updated: Note = {
      ...existing,
      title: nextTitle,
      content: input.content !== undefined ? input.content : existing.content,
      category: input.category ?? existing.category,
      tags: input.tags !== undefined ? normalizeTags(input.tags) : [...existing.tags],
      updatedAt: this.now().toISOString(),
    };
    this.state.notes[idx] = updated;
    this.save();
    return cloneNote(updated);
  }

  deleteNote(id: string): { success: boolean } {
    return this.deleteEntity("notes", id);
  }

  getAllNoteTags(): string[] {
    const seen = new Map<string, string>();
    for (const note of this.state.notes) {
      for (const tag of note.tags) {
        const trimmed = tag.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, trimmed);
        }
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }

  bulkUpdateNotes(ids: string[], patch: { category?: NoteCategory }): { count: number } {
    const idSet = new Set(ids);
    const timestamp = this.now().toISOString();
    let count = 0;
    this.state.notes = this.state.notes.map((note) => {
      if (!idSet.has(note.id)) return note;
      count++;
      return {
        ...note,
        category: patch.category ?? note.category,
        updatedAt: timestamp,
      };
    });
    if (count > 0) this.save();
    return { count };
  }

  bulkDeleteNotes(ids: string[]): { count: number } {
    return this.bulkDeleteEntities("notes", ids);
  }

  // ==================== Goals ====================

  listGoals(input?: ListGoalsInput): {
    data: Goal[];
    total: number;
    limit: number;
    offset: number;
  } {
    let items = this.state.goals.map(cloneGoal);

    if (input?.status) {
      items = items.filter((g) => g.status === input.status);
    }
    if (input?.category) {
      items = items.filter((g) => g.category === input.category);
    }

    const sortBy = input?.sortBy ?? "updatedAt";
    const dir = (input?.sortOrder ?? "desc") === "asc" ? 1 : -1;

    items.sort((a, b) => {
      switch (sortBy) {
        case "title":
          return compareText(a.title, b.title, dir);
        case "targetDate":
          return compareNullableDate(a.targetDate, b.targetDate, dir);
        case "createdAt":
          return compareTimestamp(a.createdAt, b.createdAt, dir);
        default:
          return compareTimestamp(a.updatedAt, b.updatedAt, dir);
      }
    });

    return paginateItems(items, input?.limit, input?.offset);
  }

  getGoalById(id: string): Goal | null {
    const goal = this.state.goals.find((g) => g.id === id);
    return goal ? cloneGoal(goal) : null;
  }

  searchGoals(query: string, status?: GoalStatus): Goal[] {
    const q = query.trim().toLowerCase();
    return this.state.goals
      .filter((g) => {
        if (status && g.status !== status) return false;
        return (
          g.title.toLowerCase().includes(q) ||
          (g.description?.toLowerCase().includes(q) ?? false) ||
          g.milestones.some((m) => m.title.toLowerCase().includes(q))
        );
      })
      .map(cloneGoal);
  }

  createGoal(input: CreateGoalInput): Goal {
    const title = input.title.trim();
    if (!title) {
      throw new Error("Goal title is required");
    }
    const timestamp = this.now().toISOString();
    const goalId = createUuid();
    const milestones: Milestone[] = (input.milestones ?? [])
      .filter((m) => m.title.trim().length > 0)
      .map((m, idx) => ({
        id: m.id || createUuid(),
        goalId,
        title: m.title.trim(),
        completed: m.completed ?? false,
        sortOrder: m.sortOrder ?? idx,
        createdAt: timestamp,
      }));

    const goal: Goal = {
      id: goalId,
      title,
      description: input.description?.trim() ? input.description.trim() : null,
      status: input.status ?? "active",
      category: input.category ?? "other",
      targetDate: normalizeDateInput(input.targetDate),
      milestones,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state.goals = [goal, ...this.state.goals];
    this.save();
    return cloneGoal(goal);
  }

  updateGoal(input: UpdateGoalInput): Goal {
    const idx = this.state.goals.findIndex((g) => g.id === input.id);
    if (idx === -1) {
      throw new Error(`Goal not found: ${input.id}`);
    }
    const existing = this.state.goals[idx];
    const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
    if (!nextTitle) {
      throw new Error("Goal title is required");
    }
    const timestamp = this.now().toISOString();
    const existingMilestoneMap = new Map(existing.milestones.map((m) => [m.id, m]));

    const nextMilestones: Milestone[] =
      input.milestones !== undefined
        ? input.milestones
            .filter((m) => m.title.trim().length > 0)
            .map((m, sortIdx) => {
              const prev = m.id ? existingMilestoneMap.get(m.id) : undefined;
              return {
                id: prev?.id ?? (m.id || createUuid()),
                goalId: existing.id,
                title: m.title.trim(),
                completed: m.completed ?? prev?.completed ?? false,
                sortOrder: m.sortOrder ?? sortIdx,
                createdAt: prev?.createdAt ?? timestamp,
              };
            })
        : existing.milestones.map((m) => ({ ...m }));

    const updated: Goal = {
      ...existing,
      title: nextTitle,
      description:
        input.description !== undefined ? input.description?.trim() || null : existing.description,
      status: input.status ?? existing.status,
      category: input.category ?? existing.category,
      targetDate:
        input.targetDate !== undefined ? normalizeDateInput(input.targetDate) : existing.targetDate,
      milestones: nextMilestones,
      updatedAt: timestamp,
    };
    this.state.goals[idx] = updated;
    this.save();
    return cloneGoal(updated);
  }

  deleteGoal(id: string): { success: boolean } {
    return this.deleteEntity("goals", id);
  }

  toggleMilestone(goalId: string, milestoneId: string): Goal {
    const idx = this.state.goals.findIndex((g) => g.id === goalId);
    if (idx === -1) {
      throw new Error(`Goal not found: ${goalId}`);
    }
    const existing = this.state.goals[idx];
    const hasMilestone = existing.milestones.some((m) => m.id === milestoneId);
    if (!hasMilestone) {
      throw new Error(`Milestone not found: ${milestoneId}`);
    }
    const updated: Goal = {
      ...existing,
      milestones: existing.milestones.map((m) =>
        m.id === milestoneId ? { ...m, completed: !m.completed } : { ...m },
      ),
      updatedAt: this.now().toISOString(),
    };
    this.state.goals[idx] = updated;
    this.save();
    return cloneGoal(updated);
  }

  bulkDeleteGoals(ids: string[]): { count: number } {
    return this.bulkDeleteEntities("goals", ids);
  }

  // ==================== Conversations & Messages ====================

  createConversation(title?: string): Conversation {
    const timestamp = this.now().toISOString();
    const conv: Conversation = {
      id: createUuid(),
      title: title?.trim() || null,
      summary: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.state.conversations = [conv, ...this.state.conversations];
    this.state.messages[conv.id] = [];
    this.save();
    return cloneConversation(conv);
  }

  getConversation(id: string): Conversation | null {
    const conv = this.state.conversations.find((c) => c.id === id);
    return conv ? cloneConversation(conv) : null;
  }

  listConversations(): Conversation[] {
    return [...this.state.conversations]
      .sort((a, b) => compareTimestamp(a.updatedAt, b.updatedAt, -1))
      .map(cloneConversation);
  }

  searchConversations(query: string): Conversation[] {
    const q = query.trim().toLowerCase();
    const sorted = this.listConversations();
    if (!q) return sorted;

    const titleMatches: Conversation[] = [];
    const messageMatches: Conversation[] = [];

    for (const conv of sorted) {
      if ((conv.title ?? "").toLowerCase().includes(q)) {
        titleMatches.push(conv);
        continue;
      }
      const msgs = Object.prototype.hasOwnProperty.call(this.state.messages, conv.id)
        ? this.state.messages[conv.id]
        : [];
      const hasMatchingMessage = msgs.some((msg) => {
        const searchable = msg.role === "model" ? stripCardTags(msg.content) : msg.content;
        return searchable.toLowerCase().includes(q);
      });
      if (hasMatchingMessage) {
        messageMatches.push(conv);
      }
    }

    return [...titleMatches, ...messageMatches];
  }

  updateConversationTitle(id: string, title: string): Conversation {
    const idx = this.state.conversations.findIndex((c) => c.id === id);
    if (idx === -1) {
      throw new Error(`Conversation not found: ${id}`);
    }
    const trimmed = title.trim();
    if (!trimmed) {
      throw new Error("Conversation title is required");
    }
    const updated: Conversation = {
      ...this.state.conversations[idx],
      title: trimmed,
      updatedAt: this.now().toISOString(),
    };
    this.state.conversations[idx] = updated;
    this.save();
    return cloneConversation(updated);
  }

  deleteConversation(id: string): { success: boolean } {
    const before = this.state.conversations.length;
    this.state.conversations = this.state.conversations.filter((c) => c.id !== id);
    delete this.state.messages[id];
    const success = this.state.conversations.length < before;
    if (success) {
      this.save();
      this.notifyListeners(this.conversationDeletedListeners, id);
    }
    return { success };
  }

  getMessages(conversationId: string): DemoMessage[] {
    const list = Object.prototype.hasOwnProperty.call(this.state.messages, conversationId)
      ? this.state.messages[conversationId]
      : [];
    return list.map(cloneMessage);
  }

  addMessage(conversationId: string, role: "user" | "model", content: string): DemoMessage | null {
    const conv = this.state.conversations.find((c) => c.id === conversationId);
    if (!conv) {
      return null;
    }

    const timestamp = this.now().toISOString();
    conv.updatedAt = timestamp;

    const msg: DemoMessage = {
      id: createUuid(),
      conversationId,
      role,
      content,
      createdAt: timestamp,
    };

    if (!Object.prototype.hasOwnProperty.call(this.state.messages, conversationId)) {
      this.state.messages[conversationId] = [];
    }
    this.state.messages[conversationId].push(msg);
    this.save();
    return cloneMessage(msg);
  }

  editMessage(id: string, content: string): DemoMessage {
    const trimmed = content.trim();
    if (!trimmed) {
      throw new Error("Message content is required");
    }
    for (const convId of Object.keys(this.state.messages)) {
      const list = this.state.messages[convId];
      const msg = list.find((m) => m.id === id);
      if (msg) {
        if (msg.role !== "user") {
          throw new Error(`Message cannot be edited: ${id}`);
        }
        msg.content = trimmed;
        this.save();
        return cloneMessage(msg);
      }
    }
    throw new Error(`Message not found: ${id}`);
  }

  deleteMessage(id: string): { success: boolean } {
    for (const convId of Object.keys(this.state.messages)) {
      const list = this.state.messages[convId];
      const before = list.length;
      const next = list.filter((m) => m.id !== id);
      if (next.length < before) {
        this.state.messages[convId] = next;
        this.save();
        return { success: true };
      }
    }
    return { success: false };
  }
}

export function createDemoStore(options?: CreateDemoStoreOptions): DemoStore {
  return new DemoStore(options);
}

let defaultDemoStore: DemoStore | null = null;

export function getDemoStore(): DemoStore {
  if (!defaultDemoStore) {
    defaultDemoStore = createDemoStore();
  }
  return defaultDemoStore;
}

export function resetDemoStore(): void {
  getDemoStore().reset();
}

export function prepareDemoStoreForAutoDemo(): void {
  getDemoStore().prepareAutoDemoRun();
}

export function subscribeDemoStoreReset(listener: () => void): () => void {
  return getDemoStore().subscribeReset(listener);
}

export function subscribeDemoStoreExternalSync(listener: () => void): () => void {
  return getDemoStore().subscribeExternalSync(listener);
}

export function subscribeDemoStoreStorageError(listener: (error: Error) => void): () => void {
  return getDemoStore().subscribeStorageError(listener);
}

export function subscribeConversationDeleted(
  listener: (conversationId: string) => void,
): () => void {
  return getDemoStore().subscribeConversationDeleted(listener);
}
