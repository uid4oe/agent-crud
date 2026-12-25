import type { FunctionTool, ToolContext } from "@google/adk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Goal } from "../../../../domain/goal/entities/goal.entity.js";
import { GoalService } from "../../../../domain/goal/goal.service.js";
import type { GoalRepositoryPort } from "../../../../domain/goal/ports/goal.repository.port.js";
import type { GoalProps, MilestoneProps } from "../../../../domain/goal/types.js";
import { MilestoneNotFoundError } from "../../../../domain/shared/errors/index.js";
import { createGoalTools } from "./goal.tools.js";

const now = new Date("2026-01-15T12:00:00Z");
const GOAL_ID_1 = "11111111-1111-4111-8111-111111111111";
const MILESTONE_ID_1 = "22222222-2222-4222-8222-222222222222";
const MISSING_ID = "99999999-9999-4999-8999-999999999999";

function makeMilestone(overrides: Partial<MilestoneProps> = {}): MilestoneProps {
  return {
    id: MILESTONE_ID_1,
    goalId: GOAL_ID_1,
    title: "Run 5k",
    completed: false,
    sortOrder: 0,
    createdAt: now,
    ...overrides,
  };
}

function makeGoal(overrides: Partial<GoalProps> = {}): Goal {
  return Goal.reconstitute({
    id: GOAL_ID_1,
    title: "Get fit",
    description: "Improve overall fitness",
    status: "active",
    category: "fitness",
    targetDate: null,
    milestones: [makeMilestone()],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
}

function mockRepo(): GoalRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    toggleMilestone: vi.fn(),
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

describe("Goal AI tools", () => {
  let repo: ReturnType<typeof mockRepo>;
  let service: GoalService;
  let tools: TestTool[];

  beforeEach(() => {
    repo = mockRepo();
    service = new GoalService(repo);
    tools = toTestTools(createGoalTools(service));
  });

  it("creates 8 tools", () => {
    expect(tools).toHaveLength(8);
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_goals");
    expect(names).toContain("get_goal_by_id");
    expect(names).toContain("search_goals");
    expect(names).toContain("get_goal_statistics");
    expect(names).toContain("create_goal");
    expect(names).toContain("update_goal");
    expect(names).toContain("delete_goal");
    expect(names).toContain("toggle_milestone");
  });

  describe("list_goals", () => {
    it("returns all goals as JSON", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeGoal()],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_goals").execute({});
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].title).toBe("Get fit");
    });

    it("filters by status and category together via GoalService.list", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeGoal({ status: "completed", category: "nutrition" })],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_goals").execute({
        status: "completed",
        category: "nutrition",
      });
      const parsed = JSON.parse(result);

      expect(repo.findAll).toHaveBeenCalledWith(undefined, {
        status: "completed",
        category: "nutrition",
      });
      expect(parsed[0].status).toBe("completed");
      expect(parsed[0].category).toBe("nutrition");
    });

    it("returns message when no goals found", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_goals").execute({});
      expect(result).toContain("No goals found");
    });

    it("returns status-specific message when filtered and empty", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_goals").execute({ status: "abandoned" });
      expect(result).toContain("abandoned");
    });

    it("returns category-specific message when filtered and empty", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_goals").execute({ category: "sleep" });
      expect(result).toContain("sleep");
    });
  });

  describe("get_goal_by_id", () => {
    it("returns goal JSON with milestones when found", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeGoal());

      const result = await getTool(tools, "get_goal_by_id").execute({ id: GOAL_ID_1 });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe(GOAL_ID_1);
      expect(parsed.milestones).toHaveLength(1);
      expect(parsed.milestones[0].title).toBe("Run 5k");
    });

    it("returns not-found message when missing", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "get_goal_by_id").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const tool = getTool(tools, "get_goal_by_id");
      const result = await tool.execute({ id: "not-a-uuid" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.findById).not.toHaveBeenCalled();

      await expect(
        tool.raw.runAsync({ args: { id: "not-a-uuid" }, toolContext: {} as ToolContext }),
      ).rejects.toThrow(/Expected a valid UUID/);
    });
  });

  describe("search_goals", () => {
    it("returns matching goals", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeGoal()]);

      const result = await getTool(tools, "search_goals").execute({ query: "fit" });
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(repo.search).toHaveBeenCalledWith("fit", undefined);
    });

    it("passes status filter to search", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeGoal()]);

      await getTool(tools, "search_goals").execute({ query: "fit", status: "active" });
      expect(repo.search).toHaveBeenCalledWith("fit", "active");
    });

    it("returns message when no matches", async () => {
      vi.mocked(repo.search).mockResolvedValue([]);

      const result = await getTool(tools, "search_goals").execute({ query: "xyz" });
      expect(result).toContain('No goals found matching "xyz"');
    });
  });

  describe("get_goal_statistics", () => {
    it("computes counts across all pages without truncating at 50", async () => {
      const page1 = Array.from({ length: 50 }, (_, i) =>
        makeGoal({
          id: `g1-${i}`,
          status: "active",
          category: "fitness",
          milestones: [
            makeMilestone({ id: `m1-${i}`, completed: true }),
            makeMilestone({ id: `m2-${i}`, completed: false }),
          ],
        }),
      );
      const page2 = Array.from({ length: 10 }, (_, i) =>
        makeGoal({
          id: `g2-${i}`,
          status: "completed",
          category: "nutrition",
          milestones: [],
        }),
      );

      vi.mocked(repo.findAll)
        .mockResolvedValueOnce({ data: page1, total: 60, limit: 500, offset: 0 })
        .mockResolvedValueOnce({ data: page2, total: 60, limit: 500, offset: 50 });

      const result = await getTool(tools, "get_goal_statistics").execute({});
      const stats = JSON.parse(result);

      expect(stats.total).toBe(60);
      expect(stats.byStatus.active).toBe(50);
      expect(stats.byStatus.completed).toBe(10);
      expect(stats.byCategory.fitness).toBe(50);
      expect(stats.byCategory.nutrition).toBe(10);
      expect(stats.milestoneProgress).toHaveLength(60);
    });
  });

  describe("create_goal", () => {
    it("creates a goal through GoalService with trimmed title", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeGoal());

      const result = await getTool(tools, "create_goal").execute({
        title: "  Get fit  ",
        description: "Improve overall fitness",
        category: "fitness",
      });
      const parsed = JSON.parse(result);

      expect(parsed.title).toBe("Get fit");
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Get fit", status: "active" }),
      );
    });

    it("creates goal with milestones", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeGoal());

      await getTool(tools, "create_goal").execute({
        title: "Get fit",
        milestones: [{ title: "Run 5k" }, { title: "Run 10k" }],
      });

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          milestones: [
            { title: "Run 5k", sortOrder: 0 },
            { title: "Run 10k", sortOrder: 1 },
          ],
        }),
      );
    });

    it("defaults category to other when not provided", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeGoal({ category: "other" }));

      await getTool(tools, "create_goal").execute({ title: "Something" });

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ category: "other" }));
    });
  });

  describe("update_goal", () => {
    it("updates and returns JSON", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeGoal({ status: "completed" }));

      const result = await getTool(tools, "update_goal").execute({
        id: GOAL_ID_1,
        status: "completed",
      });
      const parsed = JSON.parse(result);

      expect(parsed.status).toBe("completed");
    });

    it("updates milestones preserving IDs when supplied", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeGoal());

      await getTool(tools, "update_goal").execute({
        id: GOAL_ID_1,
        milestones: [{ id: MILESTONE_ID_1, title: "Step 1", completed: true }, { title: "Step 2" }],
      });

      expect(repo.update).toHaveBeenCalledWith(
        GOAL_ID_1,
        expect.objectContaining({
          milestones: [
            { id: MILESTONE_ID_1, title: "Step 1", completed: true, sortOrder: 0 },
            { title: "Step 2", completed: false, sortOrder: 1 },
          ],
        }),
      );
    });

    it("returns not-found when goal does not exist", async () => {
      vi.mocked(repo.update).mockResolvedValue(null);

      const result = await getTool(tools, "update_goal").execute({ id: MISSING_ID, title: "Y" });
      expect(result).toContain("not found");
    });

    it("rejects invalid goal UUID or milestone UUID without calling repository", async () => {
      const badGoal = await getTool(tools, "update_goal").execute({ id: "bad", title: "Y" });
      expect(badGoal).toContain("Error: Invalid id");

      const badMilestone = await getTool(tools, "update_goal").execute({
        id: GOAL_ID_1,
        milestones: [{ id: "bad-ms", title: "Step 1" }],
      });
      expect(badMilestone).toContain("Error: Invalid milestone.id");
      expect(repo.update).not.toHaveBeenCalled();
    });
  });

  describe("delete_goal", () => {
    it("deletes and returns success message", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeGoal());
      vi.mocked(repo.delete).mockResolvedValue(true);

      const result = await getTool(tools, "delete_goal").execute({ id: GOAL_ID_1 });
      expect(result).toContain("deleted successfully");
      expect(result).toContain("Get fit");
    });

    it("returns not-found when goal doesn't exist", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "delete_goal").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const result = await getTool(tools, "delete_goal").execute({ id: "bad-id" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });

  describe("toggle_milestone", () => {
    it("toggles milestone and returns updated goal JSON", async () => {
      const toggled = makeGoal({
        milestones: [makeMilestone({ id: MILESTONE_ID_1, completed: true })],
      });
      vi.mocked(repo.toggleMilestone).mockResolvedValue(toggled);

      const result = await getTool(tools, "toggle_milestone").execute({
        goalId: GOAL_ID_1,
        milestoneId: MILESTONE_ID_1,
      });
      const parsed = JSON.parse(result);

      expect(parsed.milestones[0].completed).toBe(true);
      expect(repo.toggleMilestone).toHaveBeenCalledWith(GOAL_ID_1, MILESTONE_ID_1);
    });

    it("returns not-found when goal or milestone is missing", async () => {
      vi.mocked(repo.toggleMilestone).mockRejectedValue(
        new MilestoneNotFoundError(MISSING_ID, GOAL_ID_1),
      );

      const result = await getTool(tools, "toggle_milestone").execute({
        goalId: GOAL_ID_1,
        milestoneId: MISSING_ID,
      });
      expect(result).toContain("not found");
    });

    it("rejects invalid goalId or milestoneId without calling repository", async () => {
      const badGoal = await getTool(tools, "toggle_milestone").execute({
        goalId: "bad-goal",
        milestoneId: MILESTONE_ID_1,
      });
      expect(badGoal).toContain("Error: Invalid goalId");

      const badMs = await getTool(tools, "toggle_milestone").execute({
        goalId: GOAL_ID_1,
        milestoneId: "bad-ms",
      });
      expect(badMs).toContain("Error: Invalid milestoneId");
      expect(repo.toggleMilestone).not.toHaveBeenCalled();
    });
  });
});
