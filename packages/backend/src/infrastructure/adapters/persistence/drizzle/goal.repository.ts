import {
  type AnyColumn,
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  type CreateGoalProps,
  Goal,
  GoalNotFoundError,
  type GoalRepositoryPort,
  type GoalStatus,
  type ListGoalsInput,
  MilestoneNotFoundError,
  type PaginatedResult,
  type PaginationInput,
  type UpdateGoalProps,
} from "../../../../domain/index.js";
import type { DbClient } from "./client.js";
import {
  clampListLimit,
  escapeIlikePattern,
  MAX_SEARCH_LIMIT,
  resolveSortColumn,
} from "./query-helpers.js";
import { goals, milestones } from "./schema.js";

export class DrizzleGoalRepository implements GoalRepositoryPort {
  constructor(private readonly db: DbClient) {}

  private getSortColumn(sortBy?: string): AnyColumn {
    const sortMap: Record<string, AnyColumn> = {
      updatedAt: goals.updatedAt,
      createdAt: goals.createdAt,
      title: goals.title,
      targetDate: goals.targetDate,
    };
    return resolveSortColumn(sortMap, sortBy, goals.updatedAt);
  }

  async findAll(
    pagination?: PaginationInput,
    filters?: ListGoalsInput,
  ): Promise<PaginatedResult<Goal>> {
    const limit = clampListLimit(pagination?.limit, 50);
    const offset = Math.max(0, Math.floor(pagination?.offset ?? 0));
    const sortCol = this.getSortColumn(pagination?.sortBy);
    const isDesc = pagination?.sortOrder !== "asc";
    const orderClause =
      sortCol === goals.targetDate && isDesc
        ? sql`${goals.targetDate} DESC NULLS LAST`
        : isDesc
          ? desc(sortCol)
          : asc(sortCol);

    const conditions: SQL[] = [];
    if (filters?.status) {
      conditions.push(eq(goals.status, filters.status));
    }
    if (filters?.category) {
      conditions.push(eq(goals.category, filters.category));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [goalRecords, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(goals)
        .where(whereClause)
        .orderBy(orderClause)
        .limit(limit)
        .offset(offset),
      this.db.select({ total: count() }).from(goals).where(whereClause),
    ]);

    const data = await this.withMilestones(goalRecords);
    return { data, total, limit, offset };
  }

  async findById(id: string): Promise<Goal | null> {
    const results = await this.db.select().from(goals).where(eq(goals.id, id));
    if (!results[0]) return null;
    const [goal] = await this.withMilestones([results[0]]);
    return goal;
  }

  async search(query: string, status?: GoalStatus): Promise<Goal[]> {
    const searchPattern = `%${escapeIlikePattern(query)}%`;

    const milestoneMatch = exists(
      this.db
        .select({ one: sql`1` })
        .from(milestones)
        .where(and(eq(milestones.goalId, goals.id), ilike(milestones.title, searchPattern))),
    );

    const textCondition = or(
      ilike(goals.title, searchPattern),
      ilike(goals.description, searchPattern),
      milestoneMatch,
    );

    const whereClause = status ? and(textCondition, eq(goals.status, status)) : textCondition;

    const goalRecords = await this.db
      .select()
      .from(goals)
      .where(whereClause)
      .orderBy(desc(goals.updatedAt))
      .limit(MAX_SEARCH_LIMIT);

    return this.withMilestones(goalRecords);
  }

  async create(props: CreateGoalProps): Promise<Goal> {
    return this.db.transaction(async (tx) => {
      const [goalRecord] = await tx
        .insert(goals)
        .values({
          title: props.title,
          description: props.description ?? null,
          status: props.status ?? "active",
          category: props.category ?? "other",
          targetDate: props.targetDate ?? null,
        })
        .returning();

      let insertedMilestones: (typeof milestones.$inferSelect)[] = [];
      if (props.milestones && props.milestones.length > 0) {
        insertedMilestones = await tx
          .insert(milestones)
          .values(
            props.milestones.map((m, i) => ({
              goalId: goalRecord.id,
              title: m.title,
              completed: m.completed ?? false,
              sortOrder: m.sortOrder ?? i,
            })),
          )
          .returning();
        insertedMilestones.sort((a, b) => a.sortOrder - b.sortOrder);
      }

      return this.reconstituteGoal(goalRecord, insertedMilestones);
    });
  }

  async update(id: string, props: UpdateGoalProps): Promise<Goal | null> {
    return this.db.transaction(async (tx) => {
      const updateData: Partial<typeof goals.$inferInsert> = { updatedAt: new Date() };

      if (props.title !== undefined) updateData.title = props.title;
      if (props.description !== undefined) updateData.description = props.description;
      if (props.status !== undefined) updateData.status = props.status;
      if (props.category !== undefined) updateData.category = props.category;
      if (props.targetDate !== undefined) updateData.targetDate = props.targetDate;

      const [updatedGoalRecord] = await tx
        .update(goals)
        .set(updateData)
        .where(eq(goals.id, id))
        .returning();

      if (!updatedGoalRecord) return null;

      if (props.milestones !== undefined) {
        const existingRows = await tx
          .select({
            id: milestones.id,
            title: milestones.title,
            completed: milestones.completed,
            sortOrder: milestones.sortOrder,
          })
          .from(milestones)
          .where(eq(milestones.goalId, id));
        const existingById = new Map(existingRows.map((row) => [row.id, row]));
        const retainedIds = new Set<string>();
        const toUpdateById = new Map<
          string,
          { id: string; title: string; completed: boolean; sortOrder: number }
        >();
        const toInsert: (typeof milestones.$inferInsert)[] = [];

        for (let i = 0; i < props.milestones.length; i++) {
          const m = props.milestones[i];
          const sortOrder = m.sortOrder ?? i;
          const completed = m.completed ?? false;
          const existing = m.id ? existingById.get(m.id) : undefined;

          if (existing) {
            retainedIds.add(existing.id);
            if (
              existing.title !== m.title ||
              existing.completed !== completed ||
              existing.sortOrder !== sortOrder
            ) {
              toUpdateById.set(existing.id, {
                id: existing.id,
                title: m.title,
                completed,
                sortOrder,
              });
            } else {
              toUpdateById.delete(existing.id);
            }
          } else {
            toInsert.push({
              goalId: id,
              title: m.title,
              completed,
              sortOrder,
            });
          }
        }

        if (toUpdateById.size > 0) {
          await Promise.all(
            Array.from(toUpdateById.values(), (m) =>
              tx
                .update(milestones)
                .set({
                  title: m.title,
                  completed: m.completed,
                  sortOrder: m.sortOrder,
                })
                .where(and(eq(milestones.id, m.id), eq(milestones.goalId, id))),
            ),
          );
        }

        const removedIds = existingRows
          .map((row) => row.id)
          .filter((existingId) => !retainedIds.has(existingId));

        if (removedIds.length > 0) {
          await tx
            .delete(milestones)
            .where(and(eq(milestones.goalId, id), inArray(milestones.id, removedIds)));
        }

        if (toInsert.length > 0) {
          await tx.insert(milestones).values(toInsert);
        }
      }

      const currentMilestones = await tx
        .select()
        .from(milestones)
        .where(eq(milestones.goalId, id))
        .orderBy(asc(milestones.sortOrder));

      return this.reconstituteGoal(updatedGoalRecord, currentMilestones);
    });
  }

  async toggleMilestone(goalId: string, milestoneId: string): Promise<Goal | null> {
    return this.db.transaction(async (tx) => {
      const [goalRecord] = await tx.select().from(goals).where(eq(goals.id, goalId));

      if (!goalRecord) {
        throw new GoalNotFoundError(goalId);
      }

      const [milestone] = await tx
        .select()
        .from(milestones)
        .where(and(eq(milestones.id, milestoneId), eq(milestones.goalId, goalId)));

      if (!milestone) {
        throw new MilestoneNotFoundError(milestoneId, goalId);
      }

      await tx
        .update(milestones)
        .set({ completed: !milestone.completed })
        .where(and(eq(milestones.id, milestoneId), eq(milestones.goalId, goalId)));

      const [updatedGoalRecord] = await tx
        .update(goals)
        .set({ updatedAt: new Date() })
        .where(eq(goals.id, goalId))
        .returning();

      const updatedMilestones = await tx
        .select()
        .from(milestones)
        .where(eq(milestones.goalId, goalId))
        .orderBy(asc(milestones.sortOrder));

      return this.reconstituteGoal(updatedGoalRecord, updatedMilestones);
    });
  }

  async delete(id: string): Promise<boolean> {
    const results = await this.db.delete(goals).where(eq(goals.id, id)).returning({ id: goals.id });
    return results.length > 0;
  }

  async bulkDelete(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const results = await this.db
      .delete(goals)
      .where(inArray(goals.id, ids))
      .returning({ id: goals.id });
    return results.length;
  }

  private reconstituteGoal(
    record: typeof goals.$inferSelect,
    milestoneRecords: (typeof milestones.$inferSelect)[],
  ): Goal {
    return Goal.reconstitute({
      id: record.id,
      title: record.title,
      description: record.description,
      status: record.status,
      category: record.category,
      targetDate: record.targetDate,
      milestones: milestoneRecords.map((m) => ({
        id: m.id,
        goalId: m.goalId,
        title: m.title,
        completed: m.completed,
        sortOrder: m.sortOrder,
        createdAt: m.createdAt,
      })),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  private async withMilestones(goalRecords: (typeof goals.$inferSelect)[]): Promise<Goal[]> {
    if (goalRecords.length === 0) return [];

    const goalIds = goalRecords.map((g) => g.id);
    const allMilestones = await this.db
      .select()
      .from(milestones)
      .where(inArray(milestones.goalId, goalIds))
      .orderBy(asc(milestones.sortOrder));

    const milestonesByGoalId = new Map<string, (typeof milestones.$inferSelect)[]>();
    for (const m of allMilestones) {
      const list = milestonesByGoalId.get(m.goalId) ?? [];
      list.push(m);
      milestonesByGoalId.set(m.goalId, list);
    }

    return goalRecords.map((record) =>
      this.reconstituteGoal(record, milestonesByGoalId.get(record.id) ?? []),
    );
  }
}
