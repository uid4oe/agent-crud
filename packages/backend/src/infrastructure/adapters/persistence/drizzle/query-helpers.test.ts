import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import { isValidIsoDateString } from "../../../../domain/index.js";
import type { DbClient } from "./client.js";
import { DrizzleConversationRepository } from "./conversation.repository.js";
import { DrizzleGoalRepository } from "./goal.repository.js";
import { DrizzleMessageRepository } from "./message.repository.js";
import { MIGRATIONS_FOLDER } from "./migrate.js";
import { DrizzleNoteRepository } from "./note.repository.js";
import {
  clampListLimit,
  escapeIlikePattern,
  MAX_LIST_LIMIT,
  MAX_SEARCH_LIMIT,
  resolveSortColumn,
} from "./query-helpers.js";
import { DrizzleTaskRepository } from "./task.repository.js";

function createOrderCapturingDb() {
  let capturedOrder: SQL | undefined;
  let capturedLimit: number | undefined;
  const dialect = new PgDialect();

  const select = vi.fn().mockImplementation((fields?: unknown) => {
    // Count query returns [{ total: 0 }]
    if (fields && typeof fields === "object" && "total" in fields) {
      return {
        from: () => ({
          where: () => Promise.resolve([{ total: 0 }]),
        }),
      };
    }

    return {
      from: () => ({
        where: () => ({
          orderBy: (orderExpr: SQL) => {
            capturedOrder = orderExpr;
            return {
              limit: (limitVal: number) => {
                capturedLimit = limitVal;
                const result = Promise.resolve([]);
                return Object.assign(result, {
                  offset: () => Promise.resolve([]),
                });
              },
            };
          },
        }),
        orderBy: (orderExpr: SQL) => {
          capturedOrder = orderExpr;
          return {
            limit: (limitVal: number) => {
              capturedLimit = limitVal;
              return Promise.resolve([]);
            },
          };
        },
      }),
    };
  });

  return {
    db: { select } as unknown as DbClient,
    getOrderSql: () => (capturedOrder ? dialect.sqlToQuery(capturedOrder).sql : ""),
    getLimit: () => capturedLimit,
  };
}

describe("escapeIlikePattern", () => {
  it("escapes %, _, and \\ wildcards literally", () => {
    expect(escapeIlikePattern("100%_test\\path")).toBe("100\\%\\_test\\\\path");
    expect(escapeIlikePattern("normal query")).toBe("normal query");
  });
});

describe("isValidIsoDateString", () => {
  it("accepts YYYY-MM-DD and full ISO 8601 timestamps", () => {
    expect(isValidIsoDateString("2026-06-01")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T12:30:00Z")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T12:30:00.123+02:00")).toBe(true);
  });

  it("rejects non-ISO strings and impossible calendar dates", () => {
    expect(isValidIsoDateString("not-a-date")).toBe(false);
    expect(isValidIsoDateString("2026-02-30")).toBe(false);
    expect(isValidIsoDateString("2026-13-01")).toBe(false);
    expect(isValidIsoDateString("")).toBe(false);
  });
});

describe("Drizzle NULLS LAST sorting for nullable dates", () => {
  it("uses DESC NULLS LAST when sorting tasks descending by dueDate", async () => {
    const { db, getOrderSql } = createOrderCapturingDb();
    const repo = new DrizzleTaskRepository(db);

    await repo.findAll({ sortBy: "dueDate", sortOrder: "desc" });
    expect(getOrderSql()).toContain('"due_date" DESC NULLS LAST');

    await repo.findAll({ sortBy: "dueDate", sortOrder: "asc" });
    expect(getOrderSql()).toContain('"due_date" asc');
    expect(getOrderSql()).not.toContain("DESC NULLS LAST");
  });

  it("uses DESC NULLS LAST when sorting goals descending by targetDate", async () => {
    const { db, getOrderSql } = createOrderCapturingDb();
    const repo = new DrizzleGoalRepository(db);

    await repo.findAll({ sortBy: "targetDate", sortOrder: "desc" });
    expect(getOrderSql()).toContain('"target_date" DESC NULLS LAST');

    await repo.findAll({ sortBy: "targetDate", sortOrder: "asc" });
    expect(getOrderSql()).toContain('"target_date" asc');
    expect(getOrderSql()).not.toContain("DESC NULLS LAST");
  });
});

describe("Drizzle migrations folder resolution", () => {
  it("resolves MIGRATIONS_FOLDER relative to module directory to packages/backend/drizzle", () => {
    expect(MIGRATIONS_FOLDER.endsWith(join("packages", "backend", "drizzle"))).toBe(true);
    expect(existsSync(join(MIGRATIONS_FOLDER, "meta", "_journal.json"))).toBe(true);
  });
});

describe("Drizzle repository sort-column & defensive limit hardening", () => {
  it("resolveSortColumn ignores inherited prototype keys and falls back safely", () => {
    const sortMap = { updatedAt: "updated_at", title: "title" };
    expect(resolveSortColumn(sortMap, "title", "updated_at")).toBe("title");
    for (const protoKey of ["toString", "constructor", "__proto__", "valueOf", "hasOwnProperty"]) {
      expect(resolveSortColumn(sortMap, protoKey, "updated_at")).toBe("updated_at");
    }
  });

  it("falls back to updatedAt when prototype keys are passed as sortBy to Task, Note, and Goal repos", async () => {
    for (const protoKey of ["toString", "constructor", "__proto__", "valueOf"]) {
      const taskCapture = createOrderCapturingDb();
      await new DrizzleTaskRepository(taskCapture.db).findAll({ sortBy: protoKey });
      expect(taskCapture.getOrderSql()).toContain('"updated_at"');

      const noteCapture = createOrderCapturingDb();
      await new DrizzleNoteRepository(noteCapture.db).findAll({ sortBy: protoKey });
      expect(noteCapture.getOrderSql()).toContain('"updated_at"');

      const goalCapture = createOrderCapturingDb();
      await new DrizzleGoalRepository(goalCapture.db).findAll({ sortBy: protoKey });
      expect(goalCapture.getOrderSql()).toContain('"updated_at"');
    }
  });

  it("enforces defensive SQL limits on findAll(), findByConversationId(), and search()", async () => {
    expect(clampListLimit(undefined)).toBe(50);
    expect(clampListLimit(500)).toBe(500);
    expect(clampListLimit(5_000)).toBe(MAX_LIST_LIMIT);

    const taskCapture = createOrderCapturingDb();
    const taskRepo = new DrizzleTaskRepository(taskCapture.db);
    await taskRepo.findAll({ limit: 5_000 });
    expect(taskCapture.getLimit()).toBe(MAX_LIST_LIMIT);
    await taskRepo.search("milk");
    expect(taskCapture.getLimit()).toBe(MAX_SEARCH_LIMIT);

    const noteCapture = createOrderCapturingDb();
    const noteRepo = new DrizzleNoteRepository(noteCapture.db);
    await noteRepo.findAll({ limit: 5_000 });
    expect(noteCapture.getLimit()).toBe(MAX_LIST_LIMIT);
    await noteRepo.search("roadmap");
    expect(noteCapture.getLimit()).toBe(MAX_SEARCH_LIMIT);

    const goalCapture = createOrderCapturingDb();
    await new DrizzleGoalRepository(goalCapture.db).findAll({ limit: 5_000 });
    expect(goalCapture.getLimit()).toBe(MAX_LIST_LIMIT);

    const convCapture = createOrderCapturingDb();
    await new DrizzleConversationRepository(convCapture.db).findAll();
    expect(convCapture.getLimit()).toBe(MAX_LIST_LIMIT);

    const msgCapture = createOrderCapturingDb();
    await new DrizzleMessageRepository(msgCapture.db).findByConversationId(
      "11111111-1111-4111-8111-111111111111",
    );
    expect(msgCapture.getLimit()).toBe(MAX_LIST_LIMIT);
  });
});
