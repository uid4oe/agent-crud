import type { PaginatedResult, PaginationInput } from "../../shared/types.js";
import type { Goal } from "../entities/goal.entity.js";
import type { CreateGoalProps, GoalStatus, ListGoalsInput, UpdateGoalProps } from "../types.js";

export interface GoalRepositoryPort {
  findAll(pagination?: PaginationInput, filters?: ListGoalsInput): Promise<PaginatedResult<Goal>>;

  findById(id: string): Promise<Goal | null>;

  search(query: string, status?: GoalStatus): Promise<Goal[]>;

  create(props: CreateGoalProps): Promise<Goal>;

  update(id: string, props: UpdateGoalProps): Promise<Goal | null>;

  toggleMilestone(goalId: string, milestoneId: string): Promise<Goal | null>;

  delete(id: string): Promise<boolean>;

  bulkDelete(ids: string[]): Promise<number>;
}
