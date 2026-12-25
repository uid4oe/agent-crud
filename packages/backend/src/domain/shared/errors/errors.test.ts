import { describe, expect, it } from "vitest";
import {
  AiRateLimitedError,
  AiServiceError,
  AppError,
  ConflictError,
  DatabaseConnectionError,
  DatabaseError,
  ForbiddenError,
  GoalNotFoundError,
  InternalError,
  MilestoneNotFoundError,
  NoteNotFoundError,
  TaskNotFoundError,
  UnauthorizedError,
  ValidationError,
  wrapError,
} from "./index.js";

describe("AppError", () => {
  it("sets code, message, httpStatus, and timestamp", () => {
    const err = new AppError("VALIDATION_ERROR", "bad input", { field: "name" });

    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("bad input");
    expect(err.httpStatus).toBe(400);
    expect(err.details).toEqual({ field: "name" });
    expect(err.timestamp).toBeInstanceOf(Date);
    expect(err).toBeInstanceOf(Error);
  });

  it("toJSON includes code and message and gates stack via includeStack option", () => {
    const err = new AppError("NOT_FOUND", "gone");
    const defaultJson = err.toJSON();

    expect(defaultJson.code).toBe("NOT_FOUND");
    expect(defaultJson.message).toBe("gone");
    expect(defaultJson.stack).toBeUndefined();

    const withStack = err.toJSON({ includeStack: true });
    expect(withStack.stack).toBeDefined();
  });

  it("isAppError returns true for AppError instances", () => {
    expect(AppError.isAppError(new AppError("NOT_FOUND", "x"))).toBe(true);
    expect(AppError.isAppError(new TaskNotFoundError("1"))).toBe(true);
  });

  it("isAppError returns false for non-AppError", () => {
    expect(AppError.isAppError(new Error("plain"))).toBe(false);
    expect(AppError.isAppError("string")).toBe(false);
    expect(AppError.isAppError(null)).toBe(false);
  });
});

describe("Domain-specific errors", () => {
  it("TaskNotFoundError → 404", () => {
    const err = new TaskNotFoundError("abc");
    expect(err.httpStatus).toBe(404);
    expect(err.code).toBe("TASK_NOT_FOUND");
    expect(err.message).toContain("abc");
    expect(err.details).toEqual({ taskId: "abc" });
  });

  it("NoteNotFoundError → 404", () => {
    const err = new NoteNotFoundError("xyz");
    expect(err.httpStatus).toBe(404);
    expect(err.code).toBe("NOTE_NOT_FOUND");
  });

  it("GoalNotFoundError → 404", () => {
    const err = new GoalNotFoundError("g-1");
    expect(err.httpStatus).toBe(404);
    expect(err.code).toBe("GOAL_NOT_FOUND");
  });

  it("MilestoneNotFoundError → 404", () => {
    const err = new MilestoneNotFoundError("ms-1", "g-1");
    expect(err.httpStatus).toBe(404);
    expect(err.code).toBe("MILESTONE_NOT_FOUND");
    expect(err.details).toEqual({ milestoneId: "ms-1", goalId: "g-1" });
  });

  it("ValidationError → 400", () => {
    const err = new ValidationError("invalid", { field: "x" });
    expect(err.httpStatus).toBe(400);
  });

  it("AiServiceError → 503", () => {
    const err = new AiServiceError("API down");
    expect(err.httpStatus).toBe(503);
  });

  it("AiRateLimitedError → 429", () => {
    const err = new AiRateLimitedError(30);
    expect(err.httpStatus).toBe(429);
    expect(err.details).toEqual({ retryAfter: 30 });
  });

  it("DatabaseError → 500", () => {
    expect(new DatabaseError("fail").httpStatus).toBe(500);
  });

  it("DatabaseConnectionError → 503", () => {
    expect(new DatabaseConnectionError().httpStatus).toBe(503);
  });

  it("ConflictError → 409", () => {
    expect(new ConflictError("duplicate").httpStatus).toBe(409);
  });

  it("UnauthorizedError → 401", () => {
    expect(new UnauthorizedError().httpStatus).toBe(401);
  });

  it("ForbiddenError → 403", () => {
    expect(new ForbiddenError().httpStatus).toBe(403);
  });

  it("InternalError → 500", () => {
    expect(new InternalError().httpStatus).toBe(500);
  });
});

describe("wrapError", () => {
  it("returns AppError unchanged", () => {
    const err = new TaskNotFoundError("1");
    expect(wrapError(err)).toBe(err);
  });

  it("wraps plain Error as non-operational INTERNAL_ERROR and sanitizes toJSON without includeStack", () => {
    const wrapped = wrapError(new Error("relation secrets does not exist"));
    expect(wrapped.code).toBe("INTERNAL_ERROR");
    expect(wrapped.message).toBe("relation secrets does not exist");
    expect(wrapped.httpStatus).toBe(500);
    expect(wrapped.isOperational).toBe(false);

    const prodJson = wrapped.toJSON({ includeStack: false });
    expect(prodJson).toEqual({
      code: "INTERNAL_ERROR",
      message: "Internal server error",
      details: undefined,
      stack: undefined,
    });

    const devJson = wrapped.toJSON({ includeStack: true });
    expect(devJson.message).toBe("relation secrets does not exist");
    expect(devJson.details).toEqual({ originalName: "Error" });
    expect(devJson.stack).toBeDefined();
  });

  it("keeps operational 5xx AppError messages intact in production toJSON", () => {
    const err = new AiServiceError("Upstream model unavailable", { provider: "gemini" });
    expect(err.isOperational).toBe(true);
    expect(err.toJSON({ includeStack: false })).toEqual({
      code: "AI_SERVICE_ERROR",
      message: "Upstream model unavailable",
      details: { provider: "gemini" },
      stack: undefined,
    });
  });

  it("wraps non-Error values", () => {
    const wrapped = wrapError("string error");
    expect(wrapped.code).toBe("INTERNAL_ERROR");
    expect(wrapped.message).toBe("An unknown error occurred");
  });

  it("wraps null/undefined", () => {
    expect(wrapError(null).code).toBe("INTERNAL_ERROR");
    expect(wrapError(undefined).code).toBe("INTERNAL_ERROR");
  });
});
