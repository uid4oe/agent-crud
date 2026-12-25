import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTO_DEMO_CONVERSATION_TITLE, AUTO_DEMO_ENTITY_TITLES } from "../config/demo-prompts";
import { extractAgentTrace } from "../lib/message-parser";
import {
  createDemoStore,
  DEMO_STORAGE_KEY,
  resetDemoStore,
  type StorageAdapter,
  subscribeDemoStoreReset,
} from "./demo-store";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_ID_LENGTH,
  MAX_MESSAGE_CONTENT_LENGTH,
  MAX_NOTE_CONTENT_LENGTH,
  MAX_STORE_CONVERSATIONS,
  MAX_STORE_GOALS,
  MAX_STORE_MESSAGES,
  MAX_STORE_NOTES,
  MAX_STORE_TASKS,
  MAX_TAG_LENGTH,
  MAX_TITLE_LENGTH,
  sanitizeStoreState,
} from "./demo-store.schema";

function createMemoryStorage(): StorageAdapter & { backing: Map<string, string> } {
  const backing = new Map<string, string>();
  return {
    backing,
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => {
      backing.set(key, value);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
  };
}

describe("DemoStore", () => {
  it("initializes with rich seed data and valid embedded agent traces on seeded conversations", () => {
    const store = createDemoStore({ storage: null });

    const tasks = store.listTasks({ limit: 100 });
    expect(tasks.total).toBeGreaterThanOrEqual(8);
    expect(new Set(tasks.data.map((t) => t.status))).toEqual(
      new Set(["pending", "in_progress", "completed"]),
    );

    const notes = store.listNotes({ limit: 100 });
    expect(notes.total).toBeGreaterThanOrEqual(6);
    expect(new Set(notes.data.map((n) => n.category))).toEqual(
      new Set(["general", "idea", "reference", "meeting", "personal"]),
    );

    const goals = store.listGoals({ limit: 100 });
    expect(goals.total).toBeGreaterThanOrEqual(5);
    expect(new Set(goals.data.map((g) => g.status))).toEqual(
      new Set(["active", "completed", "abandoned"]),
    );
    expect(new Set(goals.data.map((g) => g.category))).toEqual(
      new Set(["fitness", "nutrition", "mindfulness", "sleep", "other"]),
    );

    // Seed workspace must be 100% disjoint from Auto Demo story entities
    for (const demoTaskTitle of AUTO_DEMO_ENTITY_TITLES.tasks) {
      expect(tasks.data.some((t) => t.title.toLowerCase() === demoTaskTitle.toLowerCase())).toBe(
        false,
      );
    }
    for (const demoNoteTitle of AUTO_DEMO_ENTITY_TITLES.notes) {
      expect(notes.data.some((n) => n.title.toLowerCase() === demoNoteTitle.toLowerCase())).toBe(
        false,
      );
    }
    for (const demoGoalTitle of AUTO_DEMO_ENTITY_TITLES.goals) {
      expect(goals.data.some((g) => g.title.toLowerCase() === demoGoalTitle.toLowerCase())).toBe(
        false,
      );
    }

    const conversations = store.listConversations();
    expect(conversations.length).toBeGreaterThanOrEqual(2);
    for (const conv of conversations) {
      const msgs = store.getMessages(conv.id);
      const modelMsgs = msgs.filter((m) => m.role === "model");
      expect(modelMsgs.length).toBeGreaterThanOrEqual(1);
      for (const modelMsg of modelMsgs) {
        const trace = extractAgentTrace(modelMsg.content);
        expect(trace).not.toBeNull();
        expect(trace?.version).toBe(1);
        expect(trace?.tools.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("supports full task CRUD, tag filtering, priority/date sorting, search, and pagination", () => {
    const store = createDemoStore({ storage: null });

    const created = store.createTask({
      title: "Draft RFC document",
      description: "Architecture proposal",
      priority: "high",
      dueDate: "2026-05-01",
      tags: [" rfc ", "Design", "rfc", "  "],
    });

    expect(store.getTaskById(created.id)?.title).toBe("Draft RFC document");
    expect(created.tags).toEqual(["rfc", "Design"]);
    expect(store.listTasks({ tag: "design" }).data.some((t) => t.id === created.id)).toBe(true);

    const updated = store.updateTask({
      id: created.id,
      status: "in_progress",
      priority: "low",
      tags: ["  alpha ", "ALPHA", "beta"],
    });
    expect(updated.status).toBe("in_progress");
    expect(updated.priority).toBe("low");
    expect(updated.tags).toEqual(["alpha", "beta"]);

    const cleared = store.updateTask({
      id: created.id,
      description: null,
    });
    expect(cleared.description).toBeNull();

    const bulk = store.bulkUpdateTasks([created.id], {
      status: "completed",
      dueDate: "2026-06-15",
      tags: [" shipped ", "SHIPPED", "q2"],
    });
    expect(bulk.count).toBe(1);
    const bulkUpdated = store.getTaskById(created.id);
    expect(bulkUpdated?.status).toBe("completed");
    expect(bulkUpdated?.dueDate).toBe("2026-06-15T00:00:00.000Z");
    expect(bulkUpdated?.tags).toEqual(["shipped", "q2"]);

    const found = store.searchTasks("rfc");
    expect(found.some((t) => t.id === created.id)).toBe(true);

    // Priority sort descending ranks high > normal > low
    const byPriority = store.listTasks({ sortBy: "priority", sortOrder: "desc", limit: 100 }).data;
    expect(byPriority[0].priority).toBe("high");
    expect(byPriority[byPriority.length - 1].priority).toBe("low");

    // Due date sort ascending places nulls last
    const byDue = store.listTasks({ sortBy: "dueDate", sortOrder: "asc", limit: 100 }).data;
    const firstNullIdx = byDue.findIndex((t) => t.dueDate === null);
    if (firstNullIdx !== -1) {
      expect(byDue.slice(firstNullIdx).every((t) => t.dueDate === null)).toBe(true);
    }

    // Pagination
    const page = store.listTasks({ limit: 3, offset: 2 });
    expect(page.data).toHaveLength(3);
    expect(page.limit).toBe(3);
    expect(page.offset).toBe(2);

    expect(store.deleteTask(created.id)).toEqual({ success: true });
    expect(store.getTaskById(created.id)).toBeNull();
  });

  it("supports note CRUD, tag normalization, tag/category filtering, bulk operations, and goal milestones", () => {
    const store = createDemoStore({ storage: null });

    const note = store.createNote({
      title: "Redis Caching",
      content: "Use TTL jitter to avoid thundering herd.",
      category: "reference",
      tags: [" redis ", "Caching", "REDIS", ""],
    });
    expect(note.tags).toEqual(["redis", "Caching"]);
    expect(store.getAllNoteTags()).toContain("redis");
    expect(store.listNotes({ category: "reference" }).data.some((n) => n.id === note.id)).toBe(
      true,
    );
    expect(store.listNotes({ tag: "caching" }).data.some((n) => n.id === note.id)).toBe(true);
    expect(store.searchNotes("thundering")).toHaveLength(1);

    const updatedNote = store.updateNote({
      id: note.id,
      tags: ["infra", "Infra", "  cache  "],
    });
    expect(updatedNote.tags).toEqual(["infra", "cache"]);

    const note2 = store.createNote({
      title: "Scratchpad",
      content: "Temp",
      category: "general",
    });
    expect(store.bulkUpdateNotes([note.id, note2.id], { category: "idea" })).toEqual({ count: 2 });
    expect(store.getNoteById(note.id)?.category).toBe("idea");
    expect(store.bulkDeleteNotes([note.id, note2.id])).toEqual({ count: 2 });
    expect(store.getNoteById(note.id)).toBeNull();

    const taskA = store.createTask({ title: "Bulk A" });
    const taskB = store.createTask({ title: "Bulk B" });
    expect(store.bulkDeleteTasks([taskA.id, taskB.id])).toEqual({ count: 2 });
    expect(store.getTaskById(taskA.id)).toBeNull();

    const goal = store.createGoal({
      title: "Learn Rust",
      category: "other",
      milestones: [{ title: "Read The Book" }, { title: "Build CLI tool" }],
    });
    expect(goal.milestones).toHaveLength(2);
    expect(goal.milestones[0].completed).toBe(false);

    const toggled = store.toggleMilestone(goal.id, goal.milestones[0].id);
    expect(toggled.milestones[0].completed).toBe(true);
    expect(toggled.milestones[1].completed).toBe(false);

    const goal2 = store.createGoal({ title: "Learn Go", category: "other" });
    expect(store.bulkDeleteGoals([goal.id, goal2.id])).toEqual({ count: 2 });
    expect(store.getGoalById(goal.id)).toBeNull();
  });

  it("recovers cleanly from corrupt or partial storage JSON and survives storage write exceptions", () => {
    const corruptCases: string[] = [
      "{not valid json",
      JSON.stringify({
        version: 2,
        tasks: [],
        notes: [],
        goals: [],
        conversations: [],
        messages: {},
      }),
      JSON.stringify({
        version: 1,
        tasks: [{ id: "1", title: "Broken", tags: null }],
        notes: [],
        goals: [],
        conversations: [],
        messages: {},
      }),
      JSON.stringify({
        version: 1,
        tasks: [],
        notes: [],
        goals: [],
        conversations: [],
        messages: [],
      }),
      JSON.stringify({
        version: 1,
        tasks: [],
        notes: [],
        goals: [],
        conversations: [],
        messages: { conv1: "not-an-array" },
      }),
    ];

    for (const badPayload of corruptCases) {
      const storage = createMemoryStorage();
      storage.backing.set(DEMO_STORAGE_KEY, badPayload);
      const recovered = createDemoStore({ storage });
      expect(recovered.listTasks({ limit: 100 }).total).toBeGreaterThanOrEqual(8);
      expect(recovered.listNotes({ limit: 100 }).total).toBeGreaterThanOrEqual(6);
      expect(recovered.listGoals({ limit: 100 }).total).toBeGreaterThanOrEqual(5);
    }

    // Throwing storage adapter (simulating QuotaExceededError / private browsing)
    const failingStorage: StorageAdapter = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    const inMemoryFallback = createDemoStore({ storage: failingStorage });
    const created = inMemoryFallback.createTask({ title: "Works in memory despite quota error" });
    expect(inMemoryFallback.getTaskById(created.id)?.title).toBe(
      "Works in memory despite quota error",
    );
  });

  it("persists to storage, reloads cleanly, and reliably notifies reset subscribers even if one throws", () => {
    const storage = createMemoryStorage();
    const storeA = createDemoStore({ storage });

    const created = storeA.createTask({ title: "Persisted task" });
    expect(storage.backing.has(DEMO_STORAGE_KEY)).toBe(true);

    const storeB = createDemoStore({ storage });
    expect(storeB.getTaskById(created.id)?.title).toBe("Persisted task");

    const throwingListener = vi.fn(() => {
      throw new Error("boom");
    });
    const healthyListener = vi.fn();
    const unsub1 = storeB.subscribeReset(throwingListener);
    const unsub2 = storeB.subscribeReset(healthyListener);

    storeB.reset();
    unsub1();
    unsub2();

    expect(throwingListener).toHaveBeenCalledTimes(1);
    expect(healthyListener).toHaveBeenCalledTimes(1);
    expect(storeB.getTaskById(created.id)).toBeNull();

    // Global resetDemoStore() notifies subscribeDemoStoreReset listeners
    const globalListener = vi.fn();
    const unsubGlobal = subscribeDemoStoreReset(globalListener);
    resetDemoStore();
    unsubGlobal();
    expect(globalListener).toHaveBeenCalledTimes(1);
  });

  it("supports conversation and message lifecycle and never resurrects deleted conversations", () => {
    const store = createDemoStore({ storage: null });
    const conv = store.createConversation("Test chat");
    const msg = store.addMessage(conv.id, "user", "Hello world");
    const modelMsg = store.addMessage(
      conv.id,
      "model",
      "<routing-info>TaskAgent</routing-info>\nDone",
    );
    expect(msg).not.toBeNull();
    expect(modelMsg).not.toBeNull();

    expect(store.getMessages(conv.id)).toHaveLength(2);
    const edited = store.editMessage(msg!.id, "Hello updated");
    expect(edited.content).toBe("Hello updated");

    // Model messages cannot be edited (matching backend ConversationService.editMessage)
    expect(() => store.editMessage(modelMsg!.id, "Tampered")).toThrow(/cannot be edited/i);

    const renamed = store.updateConversationTitle(conv.id, "Renamed chat");
    expect(renamed.title).toBe("Renamed chat");
    expect(store.searchConversations("renamed")).toHaveLength(1);

    // Searches message contents in addition to titles, while ignoring protocol tags
    const msgConv = store.createConversation("Unrelated title");
    store.addMessage(msgConv.id, "user", "Prepare Malmö conference slides");
    expect(store.searchConversations("malmö").map((c) => c.id)).toContain(msgConv.id);
    expect(store.searchConversations("routing-info").map((c) => c.id)).not.toContain(conv.id);

    const deletedIds: string[] = [];
    const unsubDeleted = store.subscribeConversationDeleted((id) => deletedIds.push(id));

    expect(store.deleteMessage(msg!.id)).toEqual({ success: true });
    expect(store.deleteConversation(conv.id)).toEqual({ success: true });
    unsubDeleted();

    expect(deletedIds).toEqual([conv.id]);
    expect(store.getConversation(conv.id)).toBeNull();

    // Adding a message to a deleted or nonexistent conversation returns null and never resurrects it
    expect(store.addMessage(conv.id, "model", "Late ghost reply")).toBeNull();
    expect(store.getConversation(conv.id)).toBeNull();
    expect(store.getMessages(conv.id)).toHaveLength(0);
  });

  it("salvages valid collections on partial corruption while dropping malformed entries, duplicate IDs, and orphan message buckets", () => {
    const validTs = "2026-04-15T10:00:00.000Z";
    const storage = createMemoryStorage();
    storage.backing.set(
      DEMO_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        tasks: [
          {
            id: "task-ok-1",
            title: "Valid task",
            description: null,
            status: "pending",
            priority: "high",
            dueDate: null,
            tags: ["Work", "work", "  ops  "],
            createdAt: validTs,
            updatedAt: validTs,
          },
          // Duplicate task ID -> dropped
          {
            id: "task-ok-1",
            title: "Duplicate task ID",
            description: null,
            status: "pending",
            priority: "low",
            dueDate: null,
            tags: [],
            createdAt: validTs,
            updatedAt: validTs,
          },
          // Corrupt task (invalid Feb 30 date) -> dropped without wiping valid tasks
          {
            id: "task-bad-date",
            title: "Corrupt task",
            description: null,
            status: "pending",
            priority: "normal",
            dueDate: "2026-02-30",
            tags: [],
            createdAt: validTs,
            updatedAt: validTs,
          },
        ],
        notes: [
          {
            id: "note-ok-1",
            title: "Valid note",
            content: "Kept safely",
            category: "reference",
            tags: ["api", "API"],
            createdAt: validTs,
            updatedAt: validTs,
          },
          {
            id: "note-bad",
            title: "Bad createdAt",
            content: "x",
            category: "general",
            tags: [],
            createdAt: "not-a-date",
            updatedAt: validTs,
          },
        ],
        goals: [
          {
            id: "goal-ok-1",
            title: "Valid goal",
            description: null,
            status: "active",
            category: "fitness",
            targetDate: null,
            milestones: [
              {
                id: "m-1",
                goalId: "goal-ok-1",
                title: "Valid milestone",
                completed: false,
                sortOrder: 0,
                createdAt: validTs,
              },
              // Duplicate milestone ID -> dropped
              {
                id: "m-1",
                goalId: "goal-ok-1",
                title: "Duplicate milestone",
                completed: true,
                sortOrder: 1,
                createdAt: validTs,
              },
              // Mismatched goalId -> dropped
              {
                id: "m-wrong-goal",
                goalId: "other-goal",
                title: "Wrong parent",
                completed: false,
                sortOrder: 2,
                createdAt: validTs,
              },
              // Non-finite sortOrder -> dropped
              {
                id: "m-nan",
                goalId: "goal-ok-1",
                title: "Broken sort",
                completed: false,
                sortOrder: Number.NaN,
                createdAt: validTs,
              },
            ],
            createdAt: validTs,
            updatedAt: validTs,
          },
        ],
        conversations: [
          {
            id: "conv-ok-1",
            title: "Kept conversation",
            summary: null,
            createdAt: validTs,
            updatedAt: validTs,
          },
          // Prototype-polluting conversation ID -> dropped safely
          {
            id: "__proto__",
            title: "Forbidden key conversation",
            summary: null,
            createdAt: validTs,
            updatedAt: validTs,
          },
        ],
        messages: {
          "conv-ok-1": [
            {
              id: "msg-1",
              conversationId: "conv-ok-1",
              role: "user",
              content: "Saved prompt",
              createdAt: validTs,
            },
            // Mismatched conversationId -> dropped
            {
              id: "msg-bad",
              conversationId: "conv-other",
              role: "model",
              content: "Wrong bucket",
              createdAt: validTs,
            },
          ],
          // Orphan bucket for nonexistent conversation -> pruned
          "conv-orphan": [
            {
              id: "msg-orphan",
              conversationId: "conv-orphan",
              role: "user",
              content: "Orphaned",
              createdAt: validTs,
            },
          ],
        },
      }),
    );

    const salvaged = createDemoStore({ storage });
    expect(salvaged.listTasks({ limit: 100 }).data.map((t) => t.id)).toEqual(["task-ok-1"]);
    expect(salvaged.getTaskById("task-ok-1")?.tags).toEqual(["Work", "ops"]);
    expect(salvaged.listNotes({ limit: 100 }).data.map((n) => n.id)).toEqual(["note-ok-1"]);
    expect(salvaged.getNoteById("note-ok-1")?.tags).toEqual(["api"]);
    expect(salvaged.getGoalById("goal-ok-1")?.milestones.map((m) => m.id)).toEqual(["m-1"]);
    expect(salvaged.listConversations().map((c) => c.id)).toEqual(["conv-ok-1"]);
    expect(salvaged.getMessages("conv-ok-1").map((m) => m.id)).toEqual(["msg-1"]);
    expect(salvaged.getMessages("conv-orphan")).toEqual([]);

    // Purely unusable / all-corrupt payloads still fall back to full seed state
    const unusablePayloads = [
      '{"version":1,"tasks":[{"id":"   ","title":"Task","description":null,"status":"pending","priority":"normal","dueDate":null,"tags":[],"createdAt":"2026-04-15T10:00:00.000Z","updatedAt":"2026-04-15T10:00:00.000Z"}],"notes":[],"goals":[],"conversations":[],"messages":{}}',
      '{"version":1,"tasks":[],"notes":[],"goals":[],"conversations":[],"messages":{"__proto__":[]}}',
      '{"version":1,"tasks":[],"notes":[],"goals":[],"conversations":[],"messages":{"constructor":[]}}',
      '{"version":1,"tasks":[],"notes":[],"goals":[],"conversations":[],"messages":{"prototype":[]}}',
    ];
    for (const bad of unusablePayloads) {
      const badStorage = createMemoryStorage();
      badStorage.backing.set(DEMO_STORAGE_KEY, bad);
      const recovered = createDemoStore({ storage: badStorage });
      expect(recovered.listTasks({ limit: 100 }).total).toBeGreaterThanOrEqual(8);
    }

    // Invalid date inputs rejected by normalizeDateInput
    const store = createDemoStore({ storage: null });
    expect(() => store.createTask({ title: "Bad due", dueDate: "2026-02-30" })).toThrow(
      /Invalid date/i,
    );
    expect(() => store.createGoal({ title: "Bad target", targetDate: "not-a-date" })).toThrow(
      /Invalid date/i,
    );

    // listNotes trims input.tag & getAllNoteTags deduplicates case-insensitively
    const n1 = store.createNote({
      title: "Case Tag 1",
      content: "A",
      tags: ["GraphQL"],
    });
    store.createNote({
      title: "Case Tag 2",
      content: "B",
      tags: ["graphql"],
    });
    expect(store.listNotes({ tag: "  graphql  " }).data.some((n) => n.id === n1.id)).toBe(true);
    const matchingGraphqlTags = store.getAllNoteTags().filter((t) => t.toLowerCase() === "graphql");
    expect(matchingGraphqlTags).toHaveLength(1);
  });

  describe("browser storage quota and cross-tab sync", () => {
    const originalWindow = globalThis.window;

    afterEach(() => {
      if (originalWindow === undefined) {
        // @ts-expect-error restore undefined window in node test env
        delete globalThis.window;
      } else {
        globalThis.window = originalWindow;
      }
    });

    it("loads existing saved data on startup even when localStorage quota blocks writes and emits storage error events", () => {
      const seed = createDemoStore({ storage: null });
      const savedTask = seed.createTask({ title: "Pre-existing saved task" });
      const serialized = JSON.stringify({
        version: 1,
        tasks: seed.listTasks({ limit: 100 }).data,
        notes: seed.listNotes({ limit: 100 }).data,
        goals: seed.listGoals({ limit: 100 }).data,
        conversations: seed.listConversations(),
        messages: {},
      });

      const quotaFullStorage: StorageAdapter = {
        getItem: (key) => (key === DEMO_STORAGE_KEY ? serialized : null),
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => {
          throw new Error("QuotaExceededError");
        },
      };

      const listeners = new Map<string, Set<EventListener>>();
      globalThis.window = {
        localStorage: quotaFullStorage,
        addEventListener: (type: string, fn: EventListener) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(fn);
        },
        removeEventListener: (type: string, fn: EventListener) => {
          listeners.get(type)?.delete(fn);
        },
      } as unknown as Window & typeof globalThis;

      // Default constructor uses getBrowserStorage() which must NOT reject quota-full readable storage
      const store = createDemoStore();
      expect(store.getTaskById(savedTask.id)?.title).toBe("Pre-existing saved task");

      const errors: Error[] = [];
      const unsub = store.subscribeStorageError((err) => errors.push(err));
      store.createTask({ title: "In-memory after quota" });
      unsub();
      store.dispose();

      expect(errors).toHaveLength(1);
      expect(errors[0].message).toContain("QuotaExceededError");
    });

    it("falls back cleanly to in-memory seed store when window.localStorage getter throws SecurityError", () => {
      const restrictedWindow = {};
      Object.defineProperty(restrictedWindow, "localStorage", {
        get() {
          throw new DOMException("Storage access is blocked", "SecurityError");
        },
        configurable: true,
      });
      globalThis.window = restrictedWindow as unknown as Window & typeof globalThis;

      const store = createDemoStore();
      expect(store.listTasks({ limit: 100 }).total).toBeGreaterThanOrEqual(8);
      const created = store.createTask({ title: "Created despite SecurityError" });
      expect(store.getTaskById(created.id)?.title).toBe("Created despite SecurityError");
      store.dispose();
    });

    it("initializes cleanly with seed data when initial seed write throws QuotaExceededError", () => {
      const writeFailingStorage: StorageAdapter = {
        getItem: () => null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => {},
      };

      globalThis.window = {
        localStorage: writeFailingStorage,
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as Window & typeof globalThis;

      const store = createDemoStore();
      expect(store.listTasks({ limit: 100 }).total).toBeGreaterThanOrEqual(8);
      expect(store.listNotes({ limit: 100 }).total).toBeGreaterThanOrEqual(6);
      const created = store.createTask({ title: "In-memory after initial seed quota error" });
      expect(store.getTaskById(created.id)?.title).toBe("In-memory after initial seed quota error");
      store.dispose();
    });

    it("rehydrates cross-tab StorageEvent updates without clobbering and notifies external sync and deleted-conversation listeners", () => {
      const backing = new Map<string, string>();
      const sharedLocalStorage: StorageAdapter = {
        getItem: (key) => backing.get(key) ?? null,
        setItem: (key, value) => {
          backing.set(key, value);
        },
        removeItem: (key) => {
          backing.delete(key);
        },
      };

      const listeners = new Map<string, Set<(event: StorageEvent) => void>>();
      globalThis.window = {
        localStorage: sharedLocalStorage,
        addEventListener: (type: string, fn: (event: StorageEvent) => void) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(fn);
        },
        removeEventListener: (type: string, fn: (event: StorageEvent) => void) => {
          listeners.get(type)?.delete(fn);
        },
      } as unknown as Window & typeof globalThis;

      const tabA = createDemoStore();
      const convInTabA = tabA.createConversation("Tab A conversation");
      const tabB = createDemoStore({ storage: sharedLocalStorage });

      const syncCalls = vi.fn();
      const deletedConvIds: string[] = [];
      const unsubSync = tabA.subscribeExternalSync(syncCalls);
      const unsubDeleted = tabA.subscribeConversationDeleted((id) => deletedConvIds.push(id));

      // Tab B adds a task and deletes Tab A's conversation
      const taskFromTabB = tabB.createTask({ title: "Created in Tab B" });
      tabB.deleteConversation(convInTabA.id);

      const nextPayload = backing.get(DEMO_STORAGE_KEY) ?? null;
      for (const handler of listeners.get("storage") ?? []) {
        handler({
          key: DEMO_STORAGE_KEY,
          newValue: nextPayload,
          storageArea: sharedLocalStorage,
        } as unknown as StorageEvent);
      }

      expect(syncCalls).toHaveBeenCalledTimes(1);
      expect(tabA.getTaskById(taskFromTabB.id)?.title).toBe("Created in Tab B");
      expect(tabA.getConversation(convInTabA.id)).toBeNull();
      expect(deletedConvIds).toContain(convInTabA.id);

      // Subsequent mutation in Tab A preserves Tab B's task (no clobbering)
      const taskFromTabA = tabA.createTask({ title: "Created in Tab A" });
      const reloaded = createDemoStore({ storage: sharedLocalStorage });
      expect(reloaded.getTaskById(taskFromTabB.id)?.title).toBe("Created in Tab B");
      expect(reloaded.getTaskById(taskFromTabA.id)?.title).toBe("Created in Tab A");

      unsubSync();
      unsubDeleted();
      tabA.dispose();
      tabB.dispose();
      reloaded.dispose();
    });
  });

  it("cleans up prior Auto Demo artifacts idempotently without removing user-created data", () => {
    const store = createDemoStore({ storage: null });
    const customTask = store.createTask({ title: "User custom errand" });
    const customChat = store.createConversation("My custom chat");

    store.createTask({ title: AUTO_DEMO_ENTITY_TITLES.tasks[0] });
    store.createNote({ title: AUTO_DEMO_ENTITY_TITLES.notes[0], content: "Passport" });
    store.createGoal({ title: AUTO_DEMO_ENTITY_TITLES.goals[0] });
    const demoConv = store.createConversation(AUTO_DEMO_CONVERSATION_TITLE);
    store.addMessage(demoConv.id, "user", "Demo prompt");

    store.prepareAutoDemoRun();

    expect(store.searchTasks(AUTO_DEMO_ENTITY_TITLES.tasks[0])).toHaveLength(0);
    expect(store.searchNotes(AUTO_DEMO_ENTITY_TITLES.notes[0])).toHaveLength(0);
    expect(store.searchGoals(AUTO_DEMO_ENTITY_TITLES.goals[0])).toHaveLength(0);
    expect(store.getConversation(demoConv.id)).toBeNull();
    expect(store.getMessages(demoConv.id)).toHaveLength(0);

    // User's own items remain intact
    expect(store.getTaskById(customTask.id)?.title).toBe("User custom errand");
    expect(store.getConversation(customChat.id)?.title).toBe("My custom chat");
  });

  it("enforces collection size caps and string length bounds during sanitizeStoreState rehydration", () => {
    const ts = "2026-04-15T10:00:00.000Z";

    const oversizedTasks = Array.from({ length: MAX_STORE_TASKS + 25 }, (_, i) => ({
      id: `task-${i}`,
      title: i === 0 ? "T".repeat(MAX_TITLE_LENGTH + 200) : `Task ${i}`,
      description: i === 0 ? "D".repeat(MAX_DESCRIPTION_LENGTH + 500) : null,
      status: "pending",
      priority: "normal",
      dueDate: null,
      tags: i === 0 ? ["x".repeat(MAX_TAG_LENGTH + 50)] : [],
      createdAt: ts,
      updatedAt: ts,
    }));
    // Oversized ID task should be rejected
    oversizedTasks.unshift({
      id: "id-".repeat(MAX_ID_LENGTH),
      title: "Too long ID",
      description: null,
      status: "pending",
      priority: "normal",
      dueDate: null,
      tags: [],
      createdAt: ts,
      updatedAt: ts,
    });

    const oversizedNotes = Array.from({ length: MAX_STORE_NOTES + 10 }, (_, i) => ({
      id: `note-${i}`,
      title: `Note ${i}`,
      content: i === 0 ? "N".repeat(MAX_NOTE_CONTENT_LENGTH + 1000) : "body",
      category: "general",
      tags: [],
      createdAt: ts,
      updatedAt: ts,
    }));

    const oversizedGoals = Array.from({ length: MAX_STORE_GOALS + 5 }, (_, i) => ({
      id: `goal-${i}`,
      title: `Goal ${i}`,
      description: null,
      status: "active",
      category: "other",
      targetDate: null,
      milestones: [],
      createdAt: ts,
      updatedAt: ts,
    }));

    const oversizedConvs = Array.from({ length: MAX_STORE_CONVERSATIONS + 5 }, (_, i) => ({
      id: `conv-${i}`,
      title: `Conv ${i}`,
      summary: null,
      createdAt: ts,
      updatedAt: ts,
    }));

    const oversizedMessages: Record<string, unknown[]> = {
      "conv-0": Array.from({ length: MAX_STORE_MESSAGES + 50 }, (_, i) => ({
        id: `msg-${i}`,
        conversationId: "conv-0",
        role: i % 2 === 0 ? "user" : "model",
        content: i === 0 ? "M".repeat(MAX_MESSAGE_CONTENT_LENGTH + 1000) : `Message ${i}`,
        createdAt: ts,
      })),
    };

    const { state, hadChanges } = sanitizeStoreState({
      version: 1,
      tasks: oversizedTasks,
      notes: oversizedNotes,
      goals: oversizedGoals,
      conversations: oversizedConvs,
      messages: oversizedMessages,
    });

    expect(hadChanges).toBe(true);
    expect(state).not.toBeNull();
    expect(state!.tasks).toHaveLength(MAX_STORE_TASKS);
    expect(state!.tasks[0].id).toBe("task-0");
    expect(state!.tasks[0].title).toHaveLength(MAX_TITLE_LENGTH);
    expect(state!.tasks[0].description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(state!.tasks[0].tags[0]).toHaveLength(MAX_TAG_LENGTH);

    expect(state!.notes).toHaveLength(MAX_STORE_NOTES);
    expect(state!.notes[0].content).toHaveLength(MAX_NOTE_CONTENT_LENGTH);

    expect(state!.goals).toHaveLength(MAX_STORE_GOALS);
    expect(state!.conversations).toHaveLength(MAX_STORE_CONVERSATIONS);

    const totalMessages = Object.values(state!.messages).reduce(
      (acc, list) => acc + list.length,
      0,
    );
    expect(totalMessages).toBe(MAX_STORE_MESSAGES);
    expect(state!.messages["conv-0"][0].content).toHaveLength(MAX_MESSAGE_CONTENT_LENGTH);
  });

  it("returns empty arrays for Object.prototype property names in getMessages instead of crashing", () => {
    const store = createDemoStore({ storage: null });
    expect(store.getMessages("constructor")).toEqual([]);
    expect(store.getMessages("toString")).toEqual([]);
    expect(store.getMessages("valueOf")).toEqual([]);
    expect(store.getMessages("hasOwnProperty")).toEqual([]);
    expect(store.getMessages("__proto__")).toEqual([]);
  });
});
