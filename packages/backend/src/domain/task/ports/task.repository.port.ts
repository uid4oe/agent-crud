import type { PaginatedResult, PaginationInput } from "../../shared/types.js";
import type { Task } from "../entities/task.entity.js";
import type { CreateTaskProps, ListTasksInput, TaskStatus, UpdateTaskProps } from "../types.js";

export interface TaskRepositoryPort {
  findAll(pagination?: PaginationInput, filters?: ListTasksInput): Promise<PaginatedResult<Task>>;

  findById(id: string): Promise<Task | null>;

  search(query: string, status?: TaskStatus): Promise<Task[]>;

  create(props: CreateTaskProps): Promise<Task>;

  update(id: string, props: UpdateTaskProps): Promise<Task | null>;

  delete(id: string): Promise<boolean>;

  bulkUpdate(ids: string[], props: UpdateTaskProps): Promise<number>;

  bulkDelete(ids: string[]): Promise<number>;
}
