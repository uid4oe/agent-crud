import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  TaskNotFoundError,
  TaskTitleRequiredError,
  ValidationError,
} from "../shared/errors/index.js";
import { Task } from "./entities/task.entity.js";
import type { TaskRepositoryPort } from "./ports/task.repository.port.js";
import { TaskService } from "./task.service.js";
import type { TaskProps } from "./types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const now = new Date("2026-01-15T12:00:00Z");

function makeTaskProps(overrides: Partial<TaskProps> = {}): TaskProps {
  return {
    id: "task-1",
    title: "Buy groceries",
    description: "Milk, eggs, bread",
    status: "pending",
    priority: "normal",
    dueDate: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskProps> = {}): Task {
  return Task.reconstitute(makeTaskProps(overrides));
}

function createMockRepository(): TaskRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TaskService", () => {
  let service: TaskService;
  let repo: ReturnType<typeof createMockRepository>;

  beforeEach(() => {
    repo = createMockRepository();
    service = new TaskService(repo);
  });

  // -----------------------------------------------------------------------
  // list
  // -----------------------------------------------------------------------

  describe("list", () => {
    it("returns paginated tasks when no filters", async () => {
      const tasks = [makeTask(), makeTask({ id: "task-2", title: "Do laundry" })];
      const paginated = { data: tasks, total: 2, limit: 50, offset: 0 };
      vi.mocked(repo.findAll).mockResolvedValue(paginated);

      const result = await service.list();

      expect(repo.findAll).toHaveBeenCalledWith(undefined);
      expect(result.data).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it("combines status, priority, and pagination params", async () => {
      const tasks = [makeTask({ status: "completed", priority: "high" })];
      vi.mocked(repo.findAll).mockResolvedValue({ data: tasks, total: 1, limit: 10, offset: 20 });

      const result = await service.list(
        { status: "completed", priority: "high" },
        { limit: 10, offset: 20, sortBy: "priority", sortOrder: "asc" },
      );

      expect(repo.findAll).toHaveBeenCalledWith(
        { limit: 10, offset: 20, sortBy: "priority", sortOrder: "asc" },
        { status: "completed", priority: "high" },
      );
      expect(result.data).toHaveLength(1);
    });

    it("passes pagination params through without filters", async () => {
      const paginated = { data: [], total: 0, limit: 10, offset: 20 };
      vi.mocked(repo.findAll).mockResolvedValue(paginated);

      await service.list({}, { limit: 10, offset: 20 });

      expect(repo.findAll).toHaveBeenCalledWith({ limit: 10, offset: 20 });
    });

    it("listAll fetches all pages until total is reached", async () => {
      const firstPage = Array.from({ length: 2 }, (_, i) => makeTask({ id: `t-${i}` }));
      const secondPage = [makeTask({ id: "t-2" })];
      vi.mocked(repo.findAll)
        .mockResolvedValueOnce({ data: firstPage, total: 3, limit: 500, offset: 0 })
        .mockResolvedValueOnce({ data: secondPage, total: 3, limit: 500, offset: 2 });

      const all = await service.listAll();

      expect(all).toHaveLength(3);
      expect(repo.findAll).toHaveBeenCalledTimes(2);
    });
  });

  // -----------------------------------------------------------------------
  // findById
  // -----------------------------------------------------------------------

  describe("findById", () => {
    it("returns the task when found", async () => {
      const task = makeTask();
      vi.mocked(repo.findById).mockResolvedValue(task);

      const result = await service.findById("task-1");

      expect(result?.id).toBe("task-1");
      expect(result?.title).toBe("Buy groceries");
    });

    it("returns null when not found (non-throwing)", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await service.findById("missing");

      expect(result).toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // create
  // -----------------------------------------------------------------------

  describe("create", () => {
    it("creates a task with defaults", async () => {
      const created = makeTask();
      vi.mocked(repo.create).mockResolvedValue(created);

      const result = await service.create({ title: "Buy groceries" });

      expect(repo.create).toHaveBeenCalledWith({
        title: "Buy groceries",
        description: null,
        status: "pending",
        priority: "normal",
        dueDate: undefined,
        tags: undefined,
      });
      expect(result.title).toBe("Buy groceries");
    });

    it("trims the title", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeTask());

      await service.create({ title: "  Buy groceries  " });

      expect(vi.mocked(repo.create).mock.calls[0][0].title).toBe("Buy groceries");
    });

    it("throws TaskTitleRequiredError for empty title", async () => {
      await expect(service.create({ title: "" })).rejects.toThrow(TaskTitleRequiredError);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it("throws TaskTitleRequiredError for whitespace-only title", async () => {
      await expect(service.create({ title: "   " })).rejects.toThrow(TaskTitleRequiredError);
    });

    it("throws ValidationError for invalid dueDate", async () => {
      await expect(service.create({ title: "Bad date", dueDate: "not-a-date" })).rejects.toThrow(
        ValidationError,
      );
      expect(repo.create).not.toHaveBeenCalled();
    });

    it("passes optional fields through", async () => {
      vi.mocked(repo.create).mockResolvedValue(
        makeTask({ status: "in_progress", priority: "high", tags: ["urgent"] }),
      );

      await service.create({
        title: "Urgent task",
        status: "in_progress",
        priority: "high",
        tags: ["urgent"],
        description: "Do it now",
      });

      expect(vi.mocked(repo.create).mock.calls[0][0]).toMatchObject({
        status: "in_progress",
        priority: "high",
        tags: ["urgent"],
        description: "Do it now",
      });
    });

    it("trims, drops empty entries, and deduplicates tags case-insensitively on create", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeTask({ tags: ["Work", "urgent"] }));

      await service.create({
        title: "Clean tags",
        tags: ["  Work ", "", "   ", "work", "WORK", "urgent", " URGENT "],
      });

      expect(vi.mocked(repo.create).mock.calls[0][0].tags).toEqual(["Work", "urgent"]);
    });
  });

  // -----------------------------------------------------------------------
  // update
  // -----------------------------------------------------------------------

  describe("update", () => {
    it("updates a task directly without pre-fetching via findById", async () => {
      const updated = makeTask({ title: "Updated title" });
      vi.mocked(repo.update).mockResolvedValue(updated);

      const result = await service.update({ id: "task-1", title: "Updated title" });

      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).toHaveBeenCalledWith("task-1", { title: "Updated title" });
      expect(result.title).toBe("Updated title");
    });

    it("throws TaskNotFoundError if task doesn't exist", async () => {
      vi.mocked(repo.update).mockResolvedValue(null);

      await expect(service.update({ id: "missing", title: "X" })).rejects.toThrow(
        TaskNotFoundError,
      );
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).toHaveBeenCalledWith("missing", { title: "X" });
    });

    it("throws TaskTitleRequiredError for empty title update before hitting repository", async () => {
      await expect(service.update({ id: "task-1", title: "  " })).rejects.toThrow(
        TaskTitleRequiredError,
      );
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).not.toHaveBeenCalled();
    });

    it("throws ValidationError for invalid dueDate before hitting repository", async () => {
      await expect(service.update({ id: "task-1", dueDate: "not-a-date" })).rejects.toThrow(
        ValidationError,
      );
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).not.toHaveBeenCalled();
    });

    it("only includes provided fields in update", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeTask({ status: "completed" }));

      await service.update({ id: "task-1", status: "completed" });

      expect(vi.mocked(repo.update).mock.calls[0][1]).toEqual({ status: "completed" });
    });

    it("handles null description update (clearing field)", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeTask({ description: null }));

      await service.update({ id: "task-1", description: null });

      expect(vi.mocked(repo.update).mock.calls[0][1]).toEqual({ description: null });
    });

    it("trims, drops empty entries, and deduplicates tags case-insensitively on update", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeTask({ tags: ["Alpha", "beta"] }));

      await service.update({
        id: "task-1",
        tags: [" Alpha ", " ", "alpha", "beta", "BETA", ""],
      });

      expect(vi.mocked(repo.update).mock.calls[0][1]).toEqual({ tags: ["Alpha", "beta"] });
    });
  });

  // -----------------------------------------------------------------------
  // delete
  // -----------------------------------------------------------------------

  describe("delete", () => {
    it("deletes an existing task directly without calling findById", async () => {
      vi.mocked(repo.delete).mockResolvedValue(true);

      const result = await service.delete({ id: "task-1" });

      expect(result).toBe(true);
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.delete).toHaveBeenCalledWith("task-1");
    });

    it("throws TaskNotFoundError if task doesn't exist", async () => {
      vi.mocked(repo.delete).mockResolvedValue(false);

      await expect(service.delete({ id: "missing" })).rejects.toThrow(TaskNotFoundError);
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.delete).toHaveBeenCalledWith("missing");
    });
  });

  // -----------------------------------------------------------------------
  // search
  // -----------------------------------------------------------------------

  describe("search", () => {
    it("delegates to repository", async () => {
      const tasks = [makeTask()];
      vi.mocked(repo.search).mockResolvedValue(tasks);

      const result = await service.search("groceries");

      expect(repo.search).toHaveBeenCalledWith("groceries", undefined);
      expect(result).toHaveLength(1);
    });

    it("passes status filter to search", async () => {
      vi.mocked(repo.search).mockResolvedValue([]);

      await service.search("groceries", "completed");

      expect(repo.search).toHaveBeenCalledWith("groceries", "completed");
    });
  });

  // -----------------------------------------------------------------------
  // bulk operations
  // -----------------------------------------------------------------------

  describe("bulkUpdate", () => {
    it("delegates status, priority, tags, and dueDate to repository", async () => {
      vi.mocked(repo.bulkUpdate).mockResolvedValue(3);

      const result = await service.bulkUpdate(["1", "2", "3"], {
        status: "completed",
        tags: ["done"],
        dueDate: "2026-06-01",
      });

      expect(result).toBe(3);
      expect(repo.bulkUpdate).toHaveBeenCalledWith(["1", "2", "3"], {
        status: "completed",
        tags: ["done"],
        dueDate: "2026-06-01",
      });
    });

    it("normalizes tags on bulkUpdate", async () => {
      vi.mocked(repo.bulkUpdate).mockResolvedValue(2);

      await service.bulkUpdate(["1", "2"], {
        tags: ["  sprint ", "sprint", "  ", "q1"],
      });

      expect(repo.bulkUpdate).toHaveBeenCalledWith(["1", "2"], {
        tags: ["sprint", "q1"],
      });
    });
  });

  describe("bulkDelete", () => {
    it("delegates to repository", async () => {
      vi.mocked(repo.bulkDelete).mockResolvedValue(2);

      const result = await service.bulkDelete(["1", "2"]);

      expect(result).toBe(2);
    });
  });
});

// ---------------------------------------------------------------------------
// Entity unit tests
// ---------------------------------------------------------------------------

describe("Task entity", () => {
  const props = (): TaskProps => ({
    id: "t-1",
    title: "Test",
    description: null,
    status: "pending",
    priority: "normal",
    dueDate: null,
    tags: ["a", "b"],
    createdAt: now,
    updatedAt: now,
  });

  it("reconstitutes from persisted props", () => {
    const task = Task.reconstitute(props());
    expect(task.id).toBe("t-1");
    expect(task.title).toBe("Test");
    expect(task.status).toBe("pending");
  });

  it("returns defensive copy of tags", () => {
    const task = Task.reconstitute(props());
    const tags = task.tags;
    tags.push("mutated");
    expect(task.tags).toEqual(["a", "b"]);
  });

  it("toJSON returns plain object with cloned tags", () => {
    const task = Task.reconstitute(props());
    const json = task.toJSON();
    expect(json.id).toBe("t-1");
    expect(json.tags).toEqual(["a", "b"]);
    json.tags.push("mutated");
    expect(task.tags).toEqual(["a", "b"]);
  });
});
