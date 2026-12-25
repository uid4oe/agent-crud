import { describe, expect, it, vi } from "vitest";
import type { GoalService, NoteService, TaskService } from "../../../../domain/index.js";
import {
  AiServiceError,
  AppError,
  DatabaseError,
  TaskNotFoundError,
  ValidationError,
} from "../../../../domain/index.js";
import { createLogger } from "../../../logging/index.js";
import { createCrossDomainTools } from "./cross-domain.tools.js";
import { createGoalTools } from "./goal.tools.js";
import { createNoteTools } from "./note.tools.js";
import { createTaskTools } from "./task.tools.js";
import {
  assertValidUuid,
  assertValidUuidArray,
  buildToolsTable,
  injectToolsTable,
  safeExecute,
  type ToolArgs,
  type ToolMeta,
  toolBulkIdsSchema,
  toolDescriptionSchema,
  toolNoteContentSchema,
  toolTagsSchema,
  toolTitleSchema,
  uuidArgSchema,
} from "./tool-helpers.js";

describe("safeExecute", () => {
  it("returns the result when function succeeds", async () => {
    const wrapped = safeExecute(async (args: ToolArgs) => {
      return `Created task: ${args.title}`;
    });

    const result = await wrapped({ title: "Buy milk" });

    expect(result).toBe("Created task: Buy milk");
  });

  it("returns redacted message for operational 4xx AppError", async () => {
    const fakeKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const validationWrapped = safeExecute(async () => {
      throw new ValidationError(`Invalid token ${fakeKey}`);
    });
    const notFoundWrapped = safeExecute(async () => {
      throw new TaskNotFoundError("11111111-1111-4111-8111-111111111111");
    });

    const validationResult = await validationWrapped({});
    expect(validationResult).toBe("Error: Invalid token [redacted]");
    expect(validationResult).not.toContain(fakeKey);

    const notFoundResult = await notFoundWrapped({});
    expect(notFoundResult).toBe(
      "Error: Task with id '11111111-1111-4111-8111-111111111111' not found",
    );
  });

  it("logs internally and returns generic message for operational 5xx, non-operational AppError, unexpected Error, and non-Error throws", async () => {
    const logger = createLogger({ level: "error", format: "json", enabled: true });
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => {});

    const dbWrapped = safeExecute(async () => {
      throw new DatabaseError("postgres://admin:secret@db:5432/prod");
    }, logger);
    const aiWrapped = safeExecute(async () => {
      throw new AiServiceError("Upstream secret failure");
    }, logger);
    const nonOpWrapped = safeExecute(async () => {
      throw new AppError("VALIDATION_ERROR", "Internal assertion details", undefined, {
        isOperational: false,
      });
    }, logger);
    const unexpectedWrapped = safeExecute(async () => {
      throw new Error("SELECT * FROM users failed");
    }, logger);
    const stringWrapped = safeExecute(async () => {
      throw "raw string error";
    }, logger);

    const generic = "Error: An internal error occurred while executing the tool";
    expect(await dbWrapped({})).toBe(generic);
    expect(await aiWrapped({})).toBe(generic);
    expect(await nonOpWrapped({})).toBe(generic);
    expect(await unexpectedWrapped({})).toBe(generic);
    expect(await stringWrapped({})).toBe(generic);
    expect(errorSpy).toHaveBeenCalledTimes(5);
  });

  it("passes args through as ToolArgs", async () => {
    const wrapped = safeExecute(async (args) => {
      return JSON.stringify(args);
    });

    const result = await wrapped({ status: "pending", limit: 10 });

    expect(JSON.parse(result)).toEqual({ status: "pending", limit: 10 });
  });
});

describe("buildToolsTable", () => {
  it("returns header-only table for empty tools array", () => {
    const result = buildToolsTable([]);

    expect(result).toBe("| Tool | Purpose |\n|------|---------|");
  });

  it("builds a markdown table from a single tool", () => {
    const tools: ToolMeta[] = [{ name: "create_task", description: "Create a new task" }];

    const result = buildToolsTable(tools);

    expect(result).toBe(
      "| Tool | Purpose |\n|------|---------|\n| create_task | Create a new task |",
    );
  });

  it("builds a markdown table from multiple tools", () => {
    const tools: ToolMeta[] = [
      { name: "list_tasks", description: "List all tasks" },
      { name: "create_task", description: "Create a new task" },
      { name: "delete_task", description: "Delete a task by ID" },
    ];

    const result = buildToolsTable(tools);
    const lines = result.split("\n");

    expect(lines).toHaveLength(5); // header + separator + 3 rows
    expect(lines[0]).toBe("| Tool | Purpose |");
    expect(lines[1]).toBe("|------|---------|");
    expect(lines[2]).toBe("| list_tasks | List all tasks |");
    expect(lines[3]).toBe("| create_task | Create a new task |");
    expect(lines[4]).toBe("| delete_task | Delete a task by ID |");
  });
});

describe("injectToolsTable", () => {
  it("replaces {{TOOLS_TABLE}} placeholder with generated table", () => {
    const prompt = "Some intro\n\n## Tools\n\n{{TOOLS_TABLE}}\n\n## Response";
    const tools: ToolMeta[] = [{ name: "list_tasks", description: "List all tasks" }];

    const result = injectToolsTable(prompt, tools);

    expect(result).toContain("| list_tasks | List all tasks |");
    expect(result).not.toContain("{{TOOLS_TABLE}}");
    expect(result).toContain("## Tools");
    expect(result).toContain("## Response");
  });

  it("leaves prompt unchanged when no placeholder exists", () => {
    const prompt = "No placeholder here";
    const tools: ToolMeta[] = [{ name: "create_task", description: "Create a task" }];

    const result = injectToolsTable(prompt, tools);

    expect(result).toBe("No placeholder here");
  });

  it("only replaces the first occurrence of the placeholder", () => {
    const prompt = "{{TOOLS_TABLE}} and {{TOOLS_TABLE}}";
    const tools: ToolMeta[] = [{ name: "foo", description: "bar" }];

    const result = injectToolsTable(prompt, tools);

    expect(result).toContain("| foo | bar |");
    expect(result).toContain("{{TOOLS_TABLE}}");
    // First replaced, second kept
    expect(result.indexOf("{{TOOLS_TABLE}}")).toBeGreaterThan(0);
  });
});

describe("UUID argument validation helpers", () => {
  const VALID_UUID = "11111111-1111-4111-8111-111111111111";
  const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";

  it("uuidArgSchema accepts valid UUIDs and rejects invalid values", () => {
    expect(uuidArgSchema.safeParse(VALID_UUID).success).toBe(true);
    expect(uuidArgSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(uuidArgSchema.safeParse("").success).toBe(false);
  });

  it("assertValidUuid returns UUID on valid input and throws ValidationError otherwise", () => {
    expect(assertValidUuid(VALID_UUID, "goalId")).toBe(VALID_UUID);
    expect(() => assertValidUuid("bad-id", "goalId")).toThrow(ValidationError);
    expect(() => assertValidUuid("bad-id", "goalId")).toThrow("Invalid goalId");
  });

  it("assertValidUuidArray returns array on valid input and throws ValidationError if any entry is invalid", () => {
    expect(assertValidUuidArray([VALID_UUID, VALID_UUID_2])).toEqual([VALID_UUID, VALID_UUID_2]);
    expect(() => assertValidUuidArray([VALID_UUID, "bad-id"])).toThrow(ValidationError);
    expect(() => assertValidUuidArray("not-an-array")).toThrow(ValidationError);
    expect(() => assertValidUuidArray(Array(101).fill(VALID_UUID))).toThrow(ValidationError);
  });

  it("enforces aligned length, array, and NUL-byte caps on AI tool Zod schemas and generates valid ADK declarations", () => {
    expect(toolTitleSchema.safeParse("a".repeat(501)).success).toBe(false);
    expect(toolTitleSchema.safeParse("bad\u0000title").success).toBe(false);
    expect(toolDescriptionSchema.safeParse("a".repeat(10_001)).success).toBe(false);
    expect(toolDescriptionSchema.safeParse("bad\u0000desc").success).toBe(false);
    expect(toolNoteContentSchema.safeParse("a".repeat(100_001)).success).toBe(false);
    expect(toolNoteContentSchema.safeParse("bad\u0000body").success).toBe(false);
    expect(toolTagsSchema.safeParse(Array(51).fill("tag")).success).toBe(false);
    expect(toolTagsSchema.safeParse(["bad\u0000tag"]).success).toBe(false);
    expect(toolBulkIdsSchema.safeParse([]).success).toBe(false);
    expect(toolBulkIdsSchema.safeParse(Array(101).fill(VALID_UUID)).success).toBe(false);

    const allTools = [
      ...createTaskTools({} as TaskService),
      ...createNoteTools({} as NoteService),
      ...createGoalTools({} as GoalService),
      ...createCrossDomainTools({
        taskService: {} as TaskService,
        noteService: {} as NoteService,
        goalService: {} as GoalService,
      }),
    ];

    expect(allTools).toHaveLength(30);
    for (const tool of allTools) {
      const decl = tool._getDeclaration();
      expect(decl.name).toBe(tool.name);
      expect(decl.parameters).toBeDefined();
    }
  });
});
