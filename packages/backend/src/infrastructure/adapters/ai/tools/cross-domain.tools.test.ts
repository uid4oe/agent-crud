import type { FunctionTool } from "@google/adk";
import { describe, expect, it, vi } from "vitest";
import { Goal } from "../../../../domain/goal/entities/goal.entity.js";
import { GoalService } from "../../../../domain/goal/goal.service.js";
import type { GoalRepositoryPort } from "../../../../domain/goal/ports/goal.repository.port.js";
import { Note } from "../../../../domain/note/entities/note.entity.js";
import { NoteService } from "../../../../domain/note/note.service.js";
import type { NoteRepositoryPort } from "../../../../domain/note/ports/note.repository.port.js";
import { Task } from "../../../../domain/task/entities/task.entity.js";
import type { TaskRepositoryPort } from "../../../../domain/task/ports/task.repository.port.js";
import { TaskService } from "../../../../domain/task/task.service.js";
import { createCrossDomainTools } from "./cross-domain.tools.js";

interface TestTool {
  name: string;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

function toTestTools(adkTools: FunctionTool[]): TestTool[] {
  return adkTools.map((t) => ({
    name: t.name,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accessing private execute for testing
    execute: (t as any).execute.bind(t) as TestTool["execute"],
  }));
}

const now = new Date("2026-01-15T12:00:00Z");

function makeTask() {
  return Task.reconstitute({
    id: "t-1",
    title: "Buy milk",
    description: null,
    status: "pending",
    priority: "normal",
    dueDate: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
  });
}

function makeNote() {
  return Note.reconstitute({
    id: "n-1",
    title: "Meeting",
    content: "Notes",
    category: "meeting",
    tags: ["work"],
    createdAt: now,
    updatedAt: now,
  });
}

function makeGoal() {
  return Goal.reconstitute({
    id: "g-1",
    title: "Get fit",
    description: null,
    status: "active",
    category: "fitness",
    targetDate: null,
    milestones: [],
    createdAt: now,
    updatedAt: now,
  });
}

function mockTaskRepo(overrides: Partial<TaskRepositoryPort> = {}): TaskRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
    ...overrides,
  };
}

function mockNoteRepo(overrides: Partial<NoteRepositoryPort> = {}): NoteRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getAllTags: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
    ...overrides,
  };
}

function mockGoalRepo(overrides: Partial<GoalRepositoryPort> = {}): GoalRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    toggleMilestone: vi.fn(),
    bulkDelete: vi.fn(),
    ...overrides,
  };
}

describe("Cross-domain tools", () => {
  it("returns empty array when no services provided", () => {
    const tools = createCrossDomainTools({});
    expect(tools).toHaveLength(0);
  });

  it("creates two tools per provided service", () => {
    const tools = createCrossDomainTools({
      taskService: new TaskService(mockTaskRepo()),
      noteService: new NoteService(mockNoteRepo()),
    });
    expect(tools).toHaveLength(4);
    expect(tools.map((t) => t.name)).toContain("search_other_tasks");
    expect(tools.map((t) => t.name)).toContain("create_other_task");
    expect(tools.map((t) => t.name)).toContain("search_other_notes");
    expect(tools.map((t) => t.name)).toContain("create_other_note");
  });

  it("creates all six tools when all services provided", () => {
    const tools = createCrossDomainTools({
      taskService: new TaskService(mockTaskRepo()),
      noteService: new NoteService(mockNoteRepo()),
      goalService: new GoalService(mockGoalRepo()),
    });
    expect(tools).toHaveLength(6);
  });

  describe("search_other_tasks", () => {
    it("returns limited fields (read-only)", async () => {
      const taskRepo = mockTaskRepo({ search: vi.fn().mockResolvedValue([makeTask()]) });
      const tools = toTestTools(createCrossDomainTools({ taskService: new TaskService(taskRepo) }));
      const tool = tools.find((t) => t.name === "search_other_tasks")!;

      const result = await tool.execute({ query: "milk" });
      const parsed = JSON.parse(result);

      expect(parsed[0]).toEqual({
        id: "t-1",
        title: "Buy milk",
        status: "pending",
        priority: "normal",
      });
      expect(parsed[0].description).toBeUndefined();
      expect(parsed[0].createdAt).toBeUndefined();
    });

    it("returns max 5 results", async () => {
      const tasks = Array.from({ length: 10 }, (_, i) =>
        Task.reconstitute({
          id: `t-${i}`,
          title: `Task ${i}`,
          description: null,
          status: "pending",
          priority: "normal",
          dueDate: null,
          tags: [],
          createdAt: now,
          updatedAt: now,
        }),
      );
      const taskRepo = mockTaskRepo({ search: vi.fn().mockResolvedValue(tasks) });
      const tools = toTestTools(createCrossDomainTools({ taskService: new TaskService(taskRepo) }));
      const tool = tools.find((t) => t.name === "search_other_tasks")!;

      const result = await tool.execute({ query: "task" });
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(5);
    });

    it("returns message when no matches", async () => {
      const taskRepo = mockTaskRepo({ search: vi.fn().mockResolvedValue([]) });
      const tools = toTestTools(createCrossDomainTools({ taskService: new TaskService(taskRepo) }));
      const tool = tools.find((t) => t.name === "search_other_tasks")!;

      const result = await tool.execute({ query: "xyz" });
      expect(result).toContain("No tasks found");
    });
  });

  describe("create_other_task", () => {
    it("creates a task via TaskService with validation and trimming", async () => {
      const createFn = vi.fn().mockResolvedValue(makeTask());
      const taskRepo = mockTaskRepo({ create: createFn });
      const tools = toTestTools(createCrossDomainTools({ taskService: new TaskService(taskRepo) }));
      const tool = tools.find((t) => t.name === "create_other_task")!;

      const result = await tool.execute({
        title: "  Buy milk  ",
        priority: "high",
        tags: ["errand"],
      });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe("t-1");
      expect(createFn).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Buy milk",
          status: "pending",
          priority: "high",
          tags: ["errand"],
        }),
      );
    });

    it("returns Error string when title is whitespace-only", async () => {
      const taskRepo = mockTaskRepo();
      const tools = toTestTools(createCrossDomainTools({ taskService: new TaskService(taskRepo) }));
      const tool = tools.find((t) => t.name === "create_other_task")!;

      const result = await tool.execute({ title: "   " });

      expect(result).toContain("Error:");
      expect(taskRepo.create).not.toHaveBeenCalled();
    });
  });

  describe("search_other_notes & create_other_note", () => {
    it("returns limited fields on search", async () => {
      const noteRepo = mockNoteRepo({ search: vi.fn().mockResolvedValue([makeNote()]) });
      const tools = toTestTools(createCrossDomainTools({ noteService: new NoteService(noteRepo) }));
      const tool = tools.find((t) => t.name === "search_other_notes")!;

      const result = await tool.execute({ query: "meeting" });
      const parsed = JSON.parse(result);

      expect(parsed[0]).toEqual({
        id: "n-1",
        title: "Meeting",
        category: "meeting",
        tags: ["work"],
      });
      expect(parsed[0].content).toBeUndefined();
    });

    it("creates a note via NoteService", async () => {
      const createFn = vi.fn().mockResolvedValue(makeNote());
      const noteRepo = mockNoteRepo({ create: createFn });
      const tools = toTestTools(createCrossDomainTools({ noteService: new NoteService(noteRepo) }));
      const tool = tools.find((t) => t.name === "create_other_note")!;

      const result = await tool.execute({
        title: "  Meeting  ",
        content: "Action items",
        category: "meeting",
        tags: ["work"],
      });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe("n-1");
      expect(createFn).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Meeting",
          content: "Action items",
          category: "meeting",
          tags: ["work"],
        }),
      );
    });
  });

  describe("search_other_goals & create_other_goal", () => {
    it("returns limited fields on search", async () => {
      const goalRepo = mockGoalRepo({ search: vi.fn().mockResolvedValue([makeGoal()]) });
      const tools = toTestTools(createCrossDomainTools({ goalService: new GoalService(goalRepo) }));
      const tool = tools.find((t) => t.name === "search_other_goals")!;

      const result = await tool.execute({ query: "fit" });
      const parsed = JSON.parse(result);

      expect(parsed[0]).toEqual({
        id: "g-1",
        title: "Get fit",
        status: "active",
        category: "fitness",
      });
      expect(parsed[0].milestones).toBeUndefined();
    });

    it("creates a goal via GoalService", async () => {
      const createFn = vi.fn().mockResolvedValue(makeGoal());
      const goalRepo = mockGoalRepo({ create: createFn });
      const tools = toTestTools(createCrossDomainTools({ goalService: new GoalService(goalRepo) }));
      const tool = tools.find((t) => t.name === "create_other_goal")!;

      const result = await tool.execute({
        title: "  Get fit  ",
        description: "Run 5k",
        category: "fitness",
      });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe("g-1");
      expect(createFn).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Get fit",
          description: "Run 5k",
          category: "fitness",
          status: "active",
        }),
      );
    });
  });
});
