import {
  type AnyColumn,
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  type CreateTaskProps,
  type ListTasksInput,
  type PaginatedResult,
  type PaginationInput,
  Task,
  type TaskRepositoryPort,
  type TaskStatus,
  type UpdateTaskProps,
} from "../../../../domain/index.js";
import type { DbClient } from "./client.js";
import {
  clampListLimit,
  escapeIlikePattern,
  MAX_SEARCH_LIMIT,
  resolveSortColumn,
} from "./query-helpers.js";
import { tasks } from "./schema.js";

export class DrizzleTaskRepository implements TaskRepositoryPort {
  constructor(private readonly db: DbClient) {}

  private getSortColumn(sortBy?: string): AnyColumn {
    const sortMap: Record<string, AnyColumn> = {
      updatedAt: tasks.updatedAt,
      createdAt: tasks.createdAt,
      title: tasks.title,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
    };
    return resolveSortColumn(sortMap, sortBy, tasks.updatedAt);
  }

  async findAll(
    pagination?: PaginationInput,
    filters?: ListTasksInput,
  ): Promise<PaginatedResult<Task>> {
    const limit = clampListLimit(pagination?.limit, 50);
    const offset = Math.max(0, Math.floor(pagination?.offset ?? 0));
    const sortCol = this.getSortColumn(pagination?.sortBy);
    const isDesc = pagination?.sortOrder !== "asc";
    const orderClause =
      sortCol === tasks.dueDate && isDesc
        ? sql`${tasks.dueDate} DESC NULLS LAST`
        : isDesc
          ? desc(sortCol)
          : asc(sortCol);

    const conditions: SQL[] = [];
    if (filters?.status) {
      conditions.push(eq(tasks.status, filters.status));
    }
    if (filters?.priority) {
      conditions.push(eq(tasks.priority, filters.priority));
    }
    if (filters?.tag) {
      conditions.push(sql`${tasks.tags} @> ${JSON.stringify([filters.tag])}::jsonb`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [results, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(tasks)
        .where(whereClause)
        .orderBy(orderClause)
        .limit(limit)
        .offset(offset),
      this.db.select({ total: count() }).from(tasks).where(whereClause),
    ]);

    return {
      data: results.map(this.toDomain),
      total,
      limit,
      offset,
    };
  }

  async findById(id: string): Promise<Task | null> {
    const results = await this.db.select().from(tasks).where(eq(tasks.id, id));
    return results[0] ? this.toDomain(results[0]) : null;
  }

  async search(query: string, status?: TaskStatus): Promise<Task[]> {
    const searchPattern = `%${escapeIlikePattern(query)}%`;

    const textCondition = or(
      ilike(tasks.title, searchPattern),
      ilike(tasks.description, searchPattern),
    );

    const whereClause = status ? and(textCondition, eq(tasks.status, status)) : textCondition;

    const results = await this.db
      .select()
      .from(tasks)
      .where(whereClause)
      .orderBy(desc(tasks.updatedAt))
      .limit(MAX_SEARCH_LIMIT);

    return results.map(this.toDomain);
  }

  async create(props: CreateTaskProps): Promise<Task> {
    const results = await this.db
      .insert(tasks)
      .values({
        title: props.title,
        description: props.description ?? null,
        status: props.status ?? "pending",
        priority: props.priority ?? "normal",
        dueDate: props.dueDate ? new Date(props.dueDate) : null,
        tags: props.tags ?? [],
      })
      .returning();

    return this.toDomain(results[0]);
  }

  async update(id: string, props: UpdateTaskProps): Promise<Task | null> {
    const updateData: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };

    if (props.title !== undefined) updateData.title = props.title;
    if (props.description !== undefined) updateData.description = props.description;
    if (props.status !== undefined) updateData.status = props.status;
    if (props.priority !== undefined) updateData.priority = props.priority;
    if (props.dueDate !== undefined) {
      updateData.dueDate = props.dueDate ? new Date(props.dueDate) : null;
    }
    if (props.tags !== undefined) updateData.tags = props.tags;

    const results = await this.db.update(tasks).set(updateData).where(eq(tasks.id, id)).returning();

    return results[0] ? this.toDomain(results[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const results = await this.db.delete(tasks).where(eq(tasks.id, id)).returning({ id: tasks.id });
    return results.length > 0;
  }

  async bulkUpdate(ids: string[], props: UpdateTaskProps): Promise<number> {
    if (ids.length === 0) return 0;
    const updateData: Partial<typeof tasks.$inferInsert> = { updatedAt: new Date() };
    if (props.title !== undefined) updateData.title = props.title;
    if (props.description !== undefined) updateData.description = props.description;
    if (props.status !== undefined) updateData.status = props.status;
    if (props.priority !== undefined) updateData.priority = props.priority;
    if (props.dueDate !== undefined) {
      updateData.dueDate = props.dueDate ? new Date(props.dueDate) : null;
    }
    if (props.tags !== undefined) updateData.tags = props.tags;

    const results = await this.db
      .update(tasks)
      .set(updateData)
      .where(inArray(tasks.id, ids))
      .returning({ id: tasks.id });

    return results.length;
  }

  async bulkDelete(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const results = await this.db
      .delete(tasks)
      .where(inArray(tasks.id, ids))
      .returning({ id: tasks.id });

    return results.length;
  }

  private toDomain(record: typeof tasks.$inferSelect): Task {
    return Task.reconstitute({
      id: record.id,
      title: record.title,
      description: record.description,
      status: record.status,
      priority: record.priority,
      dueDate: record.dueDate,
      tags: Array.isArray(record.tags) ? record.tags : [],
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }
}
