import type { FunctionTool, ToolContext } from "@google/adk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Task } from "../../../../domain/task/entities/task.entity.js";
import type { TaskRepositoryPort } from "../../../../domain/task/ports/task.repository.port.js";
import { TaskService } from "../../../../domain/task/task.service.js";
import type { TaskProps } from "../../../../domain/task/types.js";
import { createTaskTools } from "./task.tools.js";

const now = new Date("2026-01-15T12:00:00Z");
const TASK_ID_1 = "11111111-1111-4111-8111-111111111111";
const TASK_ID_2 = "22222222-2222-4222-8222-222222222222";
const MISSING_ID = "99999999-9999-4999-8999-999999999999";

function makeTask(overrides: Partial<TaskProps> = {}): Task {
  return Task.reconstitute({
    id: TASK_ID_1,
    title: "Buy milk",
    description: "From the store",
    status: "pending",
    priority: "normal",
    dueDate: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
}

function mockRepo(): TaskRepositoryPort {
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

interface TestTool {
  name: string;
  raw: FunctionTool;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

function toTestTools(adkTools: FunctionTool[]): TestTool[] {
  return adkTools.map((t) => ({
    name: t.name,
    raw: t,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accessing private execute for testing
    execute: (t as any).execute.bind(t) as TestTool["execute"],
  }));
}

function getTool(tools: TestTool[], name: string): TestTool {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Tool "${name}" not found`);
  return tool;
}

describe("Task AI tools", () => {
  let repo: ReturnType<typeof mockRepo>;
  let service: TaskService;
  let tools: TestTool[];

  beforeEach(() => {
    repo = mockRepo();
    service = new TaskService(repo);
    tools = toTestTools(createTaskTools(service));
  });

  it("creates 8 tools", () => {
    expect(tools).toHaveLength(8);
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_tasks");
    expect(names).toContain("get_task_by_id");
    expect(names).toContain("search_tasks");
    expect(names).toContain("get_task_statistics");
    expect(names).toContain("create_task");
    expect(names).toContain("update_task");
    expect(names).toContain("delete_task");
    expect(names).toContain("bulk_update_tasks");
  });

  describe("list_tasks", () => {
    it("returns all tasks as JSON", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeTask()],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_tasks").execute({});
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].title).toBe("Buy milk");
    });

    it("filters by status and priority via TaskService.list", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeTask({ status: "completed", priority: "high" })],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_tasks").execute({
        status: "completed",
        priority: "high",
      });
      const parsed = JSON.parse(result);

      expect(repo.findAll).toHaveBeenCalledWith(undefined, {
        status: "completed",
        priority: "high",
      });
      expect(parsed[0].status).toBe("completed");
    });

    it("returns message when no tasks found", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_tasks").execute({});
      expect(result).toContain("No tasks found");
    });
  });

  describe("get_task_by_id", () => {
    it("returns task JSON when found", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeTask());

      const result = await getTool(tools, "get_task_by_id").execute({ id: TASK_ID_1 });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe(TASK_ID_1);
    });

    it("returns not-found message when missing", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "get_task_by_id").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const tool = getTool(tools, "get_task_by_id");
      const result = await tool.execute({ id: "not-a-uuid" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.findById).not.toHaveBeenCalled();

      await expect(
        tool.raw.runAsync({ args: { id: "not-a-uuid" }, toolContext: {} as ToolContext }),
      ).rejects.toThrow(/Expected a valid UUID/);
    });
  });

  describe("search_tasks", () => {
    it("returns matching tasks", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeTask()]);

      const result = await getTool(tools, "search_tasks").execute({ query: "milk" });
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(repo.search).toHaveBeenCalledWith("milk", undefined);
    });

    it("returns message when no matches", async () => {
      vi.mocked(repo.search).mockResolvedValue([]);

      const result = await getTool(tools, "search_tasks").execute({ query: "xyz" });
      expect(result).toContain('No tasks found matching "xyz"');
    });
  });

  describe("get_task_statistics", () => {
    it("computes counts and completion rate across all pages without truncating at 50", async () => {
      const page1 = Array.from({ length: 50 }, (_, i) =>
        makeTask({ id: `p1-${i}`, status: "pending" }),
      );
      const page2 = Array.from({ length: 25 }, (_, i) =>
        makeTask({ id: `p2-${i}`, status: "completed" }),
      );
      vi.mocked(repo.findAll)
        .mockResolvedValueOnce({ data: page1, total: 75, limit: 500, offset: 0 })
        .mockResolvedValueOnce({ data: page2, total: 75, limit: 500, offset: 50 });

      const result = await getTool(tools, "get_task_statistics").execute({});
      const stats = JSON.parse(result);

      expect(stats.total).toBe(75);
      expect(stats.byStatus.pending).toBe(50);
      expect(stats.byStatus.completed).toBe(25);
      expect(stats.completionRate).toBe(33);
    });
  });

  describe("create_task", () => {
    it("creates a task through TaskService with title trimming", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeTask());

      const result = await getTool(tools, "create_task").execute({
        title: "  Buy milk  ",
        priority: "high",
      });
      const parsed = JSON.parse(result);

      expect(parsed.title).toBe("Buy milk");
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Buy milk", priority: "high" }),
      );
    });

    it("returns validation error string on blank title", async () => {
      const result = await getTool(tools, "create_task").execute({ title: "   " });

      expect(result).toContain("Error:");
      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe("update_task", () => {
    it("updates and returns JSON", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeTask({ status: "completed" }));

      const result = await getTool(tools, "update_task").execute({
        id: TASK_ID_1,
        status: "completed",
      });
      const parsed = JSON.parse(result);

      expect(parsed.status).toBe("completed");
    });

    it("treats empty string dueDate as null to clear the due date", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeTask({ dueDate: null }));

      const result = await getTool(tools, "update_task").execute({
        id: TASK_ID_1,
        dueDate: "",
      });
      const parsed = JSON.parse(result);

      expect(parsed.dueDate).toBeNull();
      expect(repo.update).toHaveBeenCalledWith(TASK_ID_1, { dueDate: null });
    });

    it("returns not-found message when task does not exist", async () => {
      vi.mocked(repo.update).mockResolvedValue(null);

      const result = await getTool(tools, "update_task").execute({ id: MISSING_ID, title: "Y" });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const result = await getTool(tools, "update_task").execute({ id: "bad-id", title: "Y" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.update).not.toHaveBeenCalled();
    });
  });

  describe("delete_task", () => {
    it("deletes and returns success message", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeTask());
      vi.mocked(repo.delete).mockResolvedValue(true);

      const result = await getTool(tools, "delete_task").execute({ id: TASK_ID_1 });
      expect(result).toContain("deleted successfully");
      expect(result).toContain("Buy milk");
    });

    it("returns not-found when task doesn't exist", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "delete_task").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const result = await getTool(tools, "delete_task").execute({ id: "not-a-uuid" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });

  describe("bulk_update_tasks", () => {
    it("persists status, priority, tags, and dueDate via TaskService", async () => {
      vi.mocked(repo.bulkUpdate).mockResolvedValue(2);

      const result = await getTool(tools, "bulk_update_tasks").execute({
        ids: [TASK_ID_1, TASK_ID_2],
        status: "completed",
        priority: "high",
        tags: ["sprint", "done"],
        dueDate: "2026-06-01",
      });

      expect(result).toBe("Successfully updated 2 of 2 tasks");
      expect(repo.bulkUpdate).toHaveBeenCalledWith([TASK_ID_1, TASK_ID_2], {
        status: "completed",
        priority: "high",
        tags: ["sprint", "done"],
        dueDate: "2026-06-01",
      });
    });

    it("clears dueDate when empty string is passed and rejects invalid UUID arrays", async () => {
      vi.mocked(repo.bulkUpdate).mockResolvedValue(1);

      await getTool(tools, "bulk_update_tasks").execute({
        ids: [TASK_ID_1],
        dueDate: "",
      });
      expect(repo.bulkUpdate).toHaveBeenCalledWith([TASK_ID_1], { dueDate: null });

      const errResult = await getTool(tools, "bulk_update_tasks").execute({
        ids: [TASK_ID_1, "bad-uuid"],
        status: "completed",
      });
      expect(errResult).toContain("Error: Invalid ids");
      expect(repo.bulkUpdate).toHaveBeenCalledTimes(1);
    });
  });
});
