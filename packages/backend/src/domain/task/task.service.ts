import {
  fetchAllPages,
  normalizeTags,
  parseIsoDate,
  TaskNotFoundError,
  TaskTitleRequiredError,
} from "../shared/index.js";
import type { PaginatedResult, PaginationInput } from "../shared/types.js";
import type { Task } from "./entities/task.entity.js";
import type { TaskRepositoryPort } from "./ports/task.repository.port.js";
import type {
  CreateTaskInput,
  DeleteTaskInput,
  ListTasksInput,
  TaskStatus,
  UpdateTaskInput,
  UpdateTaskProps,
} from "./types.js";

function normalizeFilters(input: ListTasksInput): ListTasksInput | undefined {
  const filters: ListTasksInput = {};
  if (input.status !== undefined) filters.status = input.status;
  if (input.priority !== undefined) filters.priority = input.priority;
  if (input.tag !== undefined) filters.tag = input.tag;
  return Object.keys(filters).length > 0 ? filters : undefined;
}

export class TaskService {
  constructor(private readonly taskRepository: TaskRepositoryPort) {}

  async list(
    input: ListTasksInput = {},
    pagination?: PaginationInput,
  ): Promise<PaginatedResult<Task>> {
    const filters = normalizeFilters(input);
    return filters
      ? this.taskRepository.findAll(pagination, filters)
      : this.taskRepository.findAll(pagination);
  }

  async listAll(input: ListTasksInput = {}): Promise<Task[]> {
    const filters = normalizeFilters(input);
    return fetchAllPages((pagination) =>
      filters
        ? this.taskRepository.findAll(pagination, filters)
        : this.taskRepository.findAll(pagination),
    );
  }

  async findById(id: string): Promise<Task | null> {
    return this.taskRepository.findById(id);
  }

  async create(input: CreateTaskInput): Promise<Task> {
    if (!input.title || input.title.trim().length === 0) {
      throw new TaskTitleRequiredError();
    }

    if (input.dueDate !== undefined && input.dueDate !== null) {
      parseIsoDate(input.dueDate, "dueDate");
    }

    return this.taskRepository.create({
      title: input.title.trim(),
      description: input.description ?? null,
      status: input.status ?? "pending",
      priority: input.priority ?? "normal",
      dueDate: input.dueDate,
      tags: input.tags !== undefined ? normalizeTags(input.tags) : undefined,
    });
  }

  async update(input: UpdateTaskInput): Promise<Task> {
    const updateProps: UpdateTaskProps = {};

    if (input.title !== undefined) {
      if (input.title.trim().length === 0) {
        throw new TaskTitleRequiredError();
      }
      updateProps.title = input.title.trim();
    }

    if (input.description !== undefined) updateProps.description = input.description;
    if (input.status !== undefined) updateProps.status = input.status;
    if (input.priority !== undefined) updateProps.priority = input.priority;
    if (input.dueDate !== undefined) {
      if (input.dueDate !== null) {
        parseIsoDate(input.dueDate, "dueDate");
      }
      updateProps.dueDate = input.dueDate;
    }
    if (input.tags !== undefined) updateProps.tags = normalizeTags(input.tags);

    const task = await this.taskRepository.update(input.id, updateProps);
    if (!task) {
      throw new TaskNotFoundError(input.id);
    }

    return task;
  }

  async delete(input: DeleteTaskInput): Promise<boolean> {
    const deleted = await this.taskRepository.delete(input.id);
    if (!deleted) {
      throw new TaskNotFoundError(input.id);
    }

    return true;
  }

  async search(query: string, status?: TaskStatus): Promise<Task[]> {
    return this.taskRepository.search(query, status);
  }

  async bulkUpdate(ids: string[], props: UpdateTaskProps): Promise<number> {
    if (props.dueDate !== undefined && props.dueDate !== null) {
      parseIsoDate(props.dueDate, "dueDate");
    }
    const normalizedProps: UpdateTaskProps =
      props.tags !== undefined ? { ...props, tags: normalizeTags(props.tags) } : props;
    return this.taskRepository.bulkUpdate(ids, normalizedProps);
  }

  async bulkDelete(ids: string[]): Promise<number> {
    return this.taskRepository.bulkDelete(ids);
  }
}
