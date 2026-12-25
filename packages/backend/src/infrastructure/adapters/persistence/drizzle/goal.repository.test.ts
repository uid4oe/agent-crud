import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import { InMemoryGoalRepository } from "../../../../__tests__/integration/conftest.js";
import { GoalNotFoundError, MilestoneNotFoundError } from "../../../../domain/index.js";
import type { DbClient } from "./client.js";
import { DrizzleGoalRepository } from "./goal.repository.js";
import { goals, milestones } from "./schema.js";

const now = new Date("2026-03-01T10:00:00Z");

describe("DrizzleGoalRepository", () => {
  it("reconstitutes created Goal with sorted milestones inside the transaction without calling findById", async () => {
    const goalRow = {
      id: "g-1",
      title: "Run marathon",
      description: "Train 16 weeks",
      status: "active" as const,
      category: "fitness" as const,
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    };
    const milestoneRows = [
      {
        id: "m-2",
        goalId: "g-1",
        title: "Run 10K",
        completed: false,
        sortOrder: 1,
        createdAt: now,
      },
      { id: "m-1", goalId: "g-1", title: "Run 5K", completed: true, sortOrder: 0, createdAt: now },
    ];

    let insertCalls = 0;
    const tx = {
      insert: vi.fn(() => ({
        values: vi.fn(() => ({
          returning: vi.fn(async () => (++insertCalls === 1 ? [goalRow] : [...milestoneRows])),
        })),
      })),
    };

    const externalSelect = vi.fn();
    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      select: externalSelect,
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    const created = await repo.create({
      title: "Run marathon",
      description: "Train 16 weeks",
      category: "fitness",
      milestones: [
        { title: "Run 10K", sortOrder: 1 },
        { title: "Run 5K", completed: true, sortOrder: 0 },
      ],
    });

    expect(created.id).toBe("g-1");
    expect(created.milestones.map((m) => m.title)).toEqual(["Run 5K", "Run 10K"]);
    expect(externalSelect).not.toHaveBeenCalled();
  });

  it("reconstitutes updated Goal inside the transaction without calling findById outside", async () => {
    const updatedRow = {
      id: "g-1",
      title: "Run half marathon",
      description: null,
      status: "active" as const,
      category: "fitness" as const,
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    };
    const currentMilestones = [
      { id: "m-1", goalId: "g-1", title: "Run 5K", completed: true, sortOrder: 0, createdAt: now },
    ];

    const tx = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => [updatedRow]),
          })),
        })),
      })),
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn(async () => currentMilestones),
          })),
        })),
      })),
    };

    const externalSelect = vi.fn();
    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      select: externalSelect,
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    const updated = await repo.update("g-1", { title: "Run half marathon" });

    expect(updated?.title).toBe("Run half marathon");
    expect(updated?.milestones).toHaveLength(1);
    expect(externalSelect).not.toHaveBeenCalled();
  });

  it("returns null from update inside transaction when goal does not exist", async () => {
    const tx = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => []),
          })),
        })),
      })),
    };

    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      select: vi.fn(),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    expect(await repo.update("missing", { title: "Nope" })).toBeNull();
  });

  it("skips unchanged milestones and batches modified milestone updates in parallel", async () => {
    const updatedGoalRow = {
      id: "g-1",
      title: "Run marathon",
      description: null,
      status: "active" as const,
      category: "fitness" as const,
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    };

    const existingMilestones = [
      { id: "m-unchanged", title: "Buy shoes", completed: true, sortOrder: 0 },
      { id: "m-changed-1", title: "Run 5K", completed: false, sortOrder: 1 },
      { id: "m-changed-2", title: "Run 10K", completed: false, sortOrder: 2 },
      { id: "m-removed", title: "Old step", completed: false, sortOrder: 3 },
    ];

    const finalMilestones = [
      {
        id: "m-unchanged",
        goalId: "g-1",
        title: "Buy shoes",
        completed: true,
        sortOrder: 0,
        createdAt: now,
      },
      {
        id: "m-changed-1",
        goalId: "g-1",
        title: "Run 5K fast",
        completed: true,
        sortOrder: 1,
        createdAt: now,
      },
      {
        id: "m-changed-2",
        goalId: "g-1",
        title: "Run 10K",
        completed: false,
        sortOrder: 3,
        createdAt: now,
      },
      {
        id: "m-new",
        goalId: "g-1",
        title: "Run half marathon",
        completed: false,
        sortOrder: 2,
        createdAt: now,
      },
    ];

    const milestoneUpdatePayloads: unknown[] = [];
    const deferredResolvers: Array<() => void> = [];
    let activeMilestoneUpdates = 0;
    let peakConcurrentMilestoneUpdates = 0;
    let deleteCalled = false;
    let insertedRows: unknown;

    const tx = {
      update: vi.fn((table: unknown) => ({
        set: vi.fn((data: unknown) => ({
          where: vi.fn(() => {
            if (table === goals) {
              return { returning: vi.fn(async () => [updatedGoalRow]) };
            }
            milestoneUpdatePayloads.push(data);
            activeMilestoneUpdates++;
            peakConcurrentMilestoneUpdates = Math.max(
              peakConcurrentMilestoneUpdates,
              activeMilestoneUpdates,
            );
            return new Promise<void>((resolve) => {
              deferredResolvers.push(() => {
                activeMilestoneUpdates--;
                resolve();
              });
              // Resolve both once both batched updates have started concurrently
              if (deferredResolvers.length === 2) {
                for (const done of deferredResolvers) done();
              }
            });
          }),
        })),
      })),
      select: vi.fn((fields?: unknown) => ({
        from: vi.fn(() => ({
          where: vi.fn(() =>
            fields
              ? Promise.resolve(existingMilestones)
              : { orderBy: vi.fn(async () => finalMilestones) },
          ),
        })),
      })),
      delete: vi.fn(() => ({
        where: vi.fn(async () => {
          deleteCalled = true;
        }),
      })),
      insert: vi.fn(() => ({
        values: vi.fn(async (rows: unknown) => {
          insertedRows = rows;
        }),
      })),
    };

    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    const updated = await repo.update("g-1", {
      milestones: [
        { id: "m-unchanged", title: "Buy shoes", completed: true, sortOrder: 0 },
        { id: "m-changed-1", title: "Run 5K fast", completed: true, sortOrder: 1 },
        { title: "Run half marathon", completed: false, sortOrder: 2 },
        { id: "m-changed-2", title: "Run 10K", completed: false, sortOrder: 3 },
      ],
    });

    expect(updated?.milestones).toHaveLength(4);
    expect(milestoneUpdatePayloads).toEqual([
      { title: "Run 5K fast", completed: true, sortOrder: 1 },
      { title: "Run 10K", completed: false, sortOrder: 3 },
    ]);
    expect(peakConcurrentMilestoneUpdates).toBe(2);
    expect(deleteCalled).toBe(true);
    expect(insertedRows).toEqual([
      { goalId: "g-1", title: "Run half marathon", completed: false, sortOrder: 2 },
    ]);
  });

  it("throws GoalNotFoundError from toggleMilestone when goal does not exist", async () => {
    const tx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => []),
        })),
      })),
    };

    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    await expect(repo.toggleMilestone("missing-goal", "ms-1")).rejects.toThrow(GoalNotFoundError);
  });

  it("throws MilestoneNotFoundError from toggleMilestone when milestone does not exist", async () => {
    const goalRow = {
      id: "g-1",
      title: "Run marathon",
      description: null,
      status: "active" as const,
      category: "fitness" as const,
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    };

    const tx = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => ({
          where: vi.fn(async () => (table === goals ? [goalRow] : [])),
        })),
      })),
    };

    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    await expect(repo.toggleMilestone("g-1", "missing-ms")).rejects.toThrow(MilestoneNotFoundError);
  });

  it("toggles milestone completion atomically inside toggleMilestone transaction", async () => {
    const goalRow = {
      id: "g-1",
      title: "Run marathon",
      description: null,
      status: "active" as const,
      category: "fitness" as const,
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    };
    const milestoneRow = {
      id: "ms-1",
      goalId: "g-1",
      title: "Run 5K",
      completed: false,
      sortOrder: 0,
      createdAt: now,
    };
    const toggledRow = { ...milestoneRow, completed: true };

    let milestoneSelectCount = 0;
    const setPayloads: unknown[] = [];

    const tx = {
      select: vi.fn(() => ({
        from: vi.fn((table: unknown) => ({
          where: vi.fn(() => {
            if (table === goals) {
              return Promise.resolve([goalRow]);
            }
            if (table === milestones && ++milestoneSelectCount === 1) {
              return Promise.resolve([milestoneRow]);
            }
            return { orderBy: vi.fn(async () => [toggledRow]) };
          }),
        })),
      })),
      update: vi.fn((table: unknown) => ({
        set: vi.fn((payload: unknown) => {
          setPayloads.push({ table, payload });
          return {
            where: vi.fn(() =>
              table === goals
                ? { returning: vi.fn(async () => [goalRow]) }
                : Promise.resolve(undefined),
            ),
          };
        }),
      })),
    };

    const db = {
      transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    const result = await repo.toggleMilestone("g-1", "ms-1");

    expect(result?.milestones[0].completed).toBe(true);
    expect(setPayloads[0]).toEqual({ table: milestones, payload: { completed: true } });
  });

  it("generates SQL EXISTS subquery over milestones.title in search() with defensive limit", async () => {
    let capturedWhere: SQL | undefined;
    let capturedLimit: number | undefined;

    const db = {
      select: vi.fn((fields?: unknown) => {
        // Subquery builder for `exists(this.db.select({ one: sql\`1\` }).from(milestones).where(...))`
        if (fields) {
          return {
            from: (table: unknown) => ({
              where: (cond: SQL) => ({
                getSQL: () => cond,
                table,
                cond,
              }),
            }),
          };
        }
        return {
          from: () => ({
            where: (clause: SQL) => {
              capturedWhere = clause;
              return {
                orderBy: () => ({
                  limit: async (limitVal: number) => {
                    capturedLimit = limitVal;
                    return [];
                  },
                }),
              };
            },
          }),
        };
      }),
    } as unknown as DbClient;

    const repo = new DrizzleGoalRepository(db);
    await repo.search("50%_sprint", "active");

    expect(capturedWhere).toBeDefined();
    expect(capturedLimit).toBe(200);
    const dialect = new PgDialect();
    const compiled = dialect.sqlToQuery(capturedWhere!);

    expect(compiled.sql).toContain('"goals"."title" ilike');
    expect(compiled.sql).toContain('"goals"."description" ilike');
    expect(compiled.sql).toContain("exists (");
    expect(compiled.sql).toContain('"milestones"."goal_id" = "goals"."id"');
    expect(compiled.sql).toContain('"milestones"."title" ilike');
    expect(compiled.sql).toContain('"goals"."status" =');
    expect(compiled.params).toContain("%50\\%\\_sprint%");
    expect(compiled.params).toContain("active");
  });
});

describe("InMemoryGoalRepository.search milestone parity", () => {
  it("matches goals by milestone title as well as title and description", async () => {
    const repo = new InMemoryGoalRepository();
    await repo.create({
      title: "Run a half marathon",
      description: "Summer race prep",
      status: "active",
      category: "fitness",
      milestones: [{ title: "Complete practice 21K" }, { title: "Buy carbon-plate shoes" }],
    });
    await repo.create({
      title: "Improve sleep",
      status: "completed",
      category: "sleep",
      milestones: [{ title: "Buy blackout curtains" }],
    });

    const byMilestone = await repo.search("carbon-plate");
    expect(byMilestone).toHaveLength(1);
    expect(byMilestone[0].title).toBe("Run a half marathon");

    const bothBuy = await repo.search("BUY");
    expect(bothBuy).toHaveLength(2);

    const activeBuy = await repo.search("buy", "active");
    expect(activeBuy).toHaveLength(1);
    expect(activeBuy[0].title).toBe("Run a half marathon");
  });
});
