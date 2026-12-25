import {
  fetchAllPages,
  GoalNotFoundError,
  GoalTitleRequiredError,
  MilestoneNotFoundError,
  parseIsoDate,
  ValidationError,
} from "../shared/index.js";
import type { PaginatedResult, PaginationInput } from "../shared/types.js";
import type { Goal } from "./entities/goal.entity.js";
import type { GoalRepositoryPort } from "./ports/goal.repository.port.js";
import type {
  CreateGoalInput,
  DeleteGoalInput,
  GoalCategory,
  GoalStatus,
  ListGoalsInput,
  ToggleMilestoneInput,
  UpdateGoalInput,
} from "./types.js";

function normalizeFilters(input: ListGoalsInput): ListGoalsInput | undefined {
  const filters: ListGoalsInput = {};
  if (input.status !== undefined) filters.status = input.status;
  if (input.category !== undefined) filters.category = input.category;
  return Object.keys(filters).length > 0 ? filters : undefined;
}

function normalizeMilestones<T extends { title: string }>(milestones: T[]): T[] {
  return milestones.map((milestone, index) => {
    const trimmed = milestone.title?.trim() ?? "";
    if (trimmed.length === 0) {
      throw new ValidationError("Milestone title cannot be empty", {
        field: "milestones",
        index,
      });
    }
    return {
      ...milestone,
      title: trimmed,
    };
  });
}

export class GoalService {
  constructor(private readonly goalRepository: GoalRepositoryPort) {}

  async list(
    input: ListGoalsInput = {},
    pagination?: PaginationInput,
  ): Promise<PaginatedResult<Goal>> {
    const filters = normalizeFilters(input);
    return filters
      ? this.goalRepository.findAll(pagination, filters)
      : this.goalRepository.findAll(pagination);
  }

  async listAll(input: ListGoalsInput = {}): Promise<Goal[]> {
    const filters = normalizeFilters(input);
    return fetchAllPages((pagination) =>
      filters
        ? this.goalRepository.findAll(pagination, filters)
        : this.goalRepository.findAll(pagination),
    );
  }

  async findById(id: string): Promise<Goal | null> {
    return this.goalRepository.findById(id);
  }

  async create(input: CreateGoalInput): Promise<Goal> {
    if (!input.title || input.title.trim().length === 0) {
      throw new GoalTitleRequiredError();
    }

    const targetDate = input.targetDate ? parseIsoDate(input.targetDate, "targetDate") : null;
    const milestones = normalizeMilestones(input.milestones ?? []);

    return this.goalRepository.create({
      title: input.title.trim(),
      description: input.description ?? null,
      status: input.status ?? "active",
      category: input.category ?? "other",
      targetDate,
      milestones,
    });
  }

  async update(input: UpdateGoalInput): Promise<Goal> {
    const updateProps: {
      title?: string;
      description?: string | null;
      status?: GoalStatus;
      category?: GoalCategory;
      targetDate?: Date | null;
      milestones?: { id?: string; title: string; completed?: boolean; sortOrder?: number }[];
    } = {};

    if (input.title !== undefined) {
      if (input.title.trim().length === 0) {
        throw new GoalTitleRequiredError();
      }
      updateProps.title = input.title.trim();
    }

    if (input.description !== undefined) {
      updateProps.description = input.description;
    }

    if (input.status !== undefined) {
      updateProps.status = input.status;
    }

    if (input.category !== undefined) {
      updateProps.category = input.category;
    }

    if (input.targetDate !== undefined) {
      updateProps.targetDate = input.targetDate
        ? parseIsoDate(input.targetDate, "targetDate")
        : null;
    }

    if (input.milestones !== undefined) {
      updateProps.milestones = normalizeMilestones(input.milestones);
    }

    const goal = await this.goalRepository.update(input.id, updateProps);
    if (!goal) {
      throw new GoalNotFoundError(input.id);
    }

    return goal;
  }

  async delete(input: DeleteGoalInput): Promise<boolean> {
    const deleted = await this.goalRepository.delete(input.id);
    if (!deleted) {
      throw new GoalNotFoundError(input.id);
    }

    return true;
  }

  async toggleMilestone(input: ToggleMilestoneInput): Promise<Goal> {
    const saved = await this.goalRepository.toggleMilestone(input.goalId, input.milestoneId);

    if (!saved) {
      throw new MilestoneNotFoundError(input.milestoneId, input.goalId);
    }

    return saved;
  }

  async search(query: string, status?: GoalStatus): Promise<Goal[]> {
    return this.goalRepository.search(query, status);
  }

  async bulkDelete(ids: string[]): Promise<number> {
    return this.goalRepository.bulkDelete(ids);
  }
}
