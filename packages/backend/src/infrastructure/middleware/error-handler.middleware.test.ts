import { TRPCError } from "@trpc/server";
import type { NextFunction, Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiServiceError,
  DatabaseError,
  MilestoneNotFoundError,
  TaskNotFoundError,
  ValidationError,
} from "../../domain/index.js";
import { createLogger } from "../logging/index.js";
import {
  createErrorHandlerMiddleware,
  createTRPCErrorFormatter,
  transformTRPCError,
} from "./error-handler.middleware.js";

function mockResponse(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

function silentLogger() {
  return createLogger({ enabled: false });
}

describe("createErrorHandlerMiddleware", () => {
  const logger = silentLogger();
  const handler = createErrorHandlerMiddleware(logger);
  let res: Response;

  beforeEach(() => {
    res = mockResponse();
  });

  it("maps domain NotFoundError to 404", () => {
    const err = new TaskNotFoundError("abc-123");

    handler(err, {} as Request, res, vi.fn() as NextFunction);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "TASK_NOT_FOUND" }),
      }),
    );
  });

  it("maps domain ValidationError to 400", () => {
    const err = new ValidationError("Invalid input");

    handler(err, {} as Request, res, vi.fn() as NextFunction);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("maps AiServiceError to 503 and preserves operational message", () => {
    const err = new AiServiceError("Gemini down");

    handler(err, {} as Request, res, vi.fn() as NextFunction);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: "AI_SERVICE_ERROR",
          message: "Gemini down",
        }),
      }),
    );
  });

  it("wraps unknown errors as sanitized 500 INTERNAL_ERROR without leaking message or originalName in production", () => {
    const err = new TypeError("SELECT * FROM secret_table failed");

    handler(err, {} as Request, res, vi.fn() as NextFunction);

    expect(res.status).toHaveBeenCalledWith(500);
    const body = vi.mocked(res.json).mock.calls[0][0];
    expect(body.error).toEqual({
      code: "INTERNAL_ERROR",
      message: "Internal server error",
      details: undefined,
      stack: undefined,
    });
  });

  it("delegates to next(err) when headers have already been sent", () => {
    const next = vi.fn() as unknown as NextFunction;
    const sentRes = {
      headersSent: true,
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    const err = new Error("late error");

    handler(err, {} as Request, sentRes, next);

    expect(next).toHaveBeenCalledWith(err);
    expect(sentRes.status).not.toHaveBeenCalled();
    expect(sentRes.json).not.toHaveBeenCalled();
  });

  it("includes requestId in response and respects includeStack option", () => {
    handler(new Error("x"), {} as Request, res, vi.fn() as NextFunction);

    const body = vi.mocked(res.json).mock.calls[0][0];
    expect(body).toHaveProperty("requestId");
    expect(body.error.message).toBe("Internal server error");
    expect(body.error.stack).toBeUndefined();

    const devHandler = createErrorHandlerMiddleware(logger, { includeStack: true });
    const devRes = mockResponse();
    devHandler(new Error("dev boom"), {} as Request, devRes, vi.fn() as NextFunction);
    const devBody = vi.mocked(devRes.json).mock.calls[0][0];
    expect(devBody.error.message).toBe("dev boom");
    expect(devBody.error.details).toEqual({ originalName: "Error" });
    expect(devBody.error.stack).toBeDefined();
  });

  it("redacts secrets in client-facing error messages including operational 5xx errors", () => {
    const geminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const dbUrl = `postgres://admin:topsecret@db.internal:5432/prod`;

    handler(
      new AiServiceError(`Gemini request failed with ${geminiKey}`),
      {} as Request,
      res,
      vi.fn() as NextFunction,
    );
    const aiBody = vi.mocked(res.json).mock.calls[0][0];
    expect(aiBody.error.message).toBe("Gemini request failed with [redacted]");
    expect(JSON.stringify(aiBody)).not.toContain(geminiKey);

    const dbRes = mockResponse();
    handler(
      new DatabaseError(`Connection failed for ${dbUrl}`),
      {} as Request,
      dbRes,
      vi.fn() as NextFunction,
    );
    const dbBody = vi.mocked(dbRes.json).mock.calls[0][0];
    expect(dbBody.error.message).toBe(
      "Connection failed for postgres://[redacted]@db.internal:5432/prod",
    );
    expect(JSON.stringify(dbBody)).not.toContain("topsecret");
  });
});

describe("transformTRPCError", () => {
  it("returns existing non-500 TRPCError unchanged", () => {
    const original = new TRPCError({ code: "NOT_FOUND", message: "nope" });

    const result = transformTRPCError(original);

    expect(result).toBe(original);
  });

  it("unwraps INTERNAL_SERVER_ERROR wrapping a domain AppError", () => {
    const cause = new MilestoneNotFoundError("ms-1", "goal-1");
    const wrapped = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: cause.message,
      cause,
    });

    const result = transformTRPCError(wrapped);

    expect(result.code).toBe("NOT_FOUND");
    expect(result.cause).toBe(cause);
  });

  it("maps TaskNotFoundError (404) to NOT_FOUND", () => {
    const err = new TaskNotFoundError("abc");

    const result = transformTRPCError(err);

    expect(result).toBeInstanceOf(TRPCError);
    expect(result.code).toBe("NOT_FOUND");
    expect(result.message).toContain("abc");
  });

  it("maps ValidationError (400) to BAD_REQUEST", () => {
    const result = transformTRPCError(new ValidationError("bad"));
    expect(result.code).toBe("BAD_REQUEST");
  });

  it("maps AiServiceError (503) to SERVICE_UNAVAILABLE", () => {
    const result = transformTRPCError(new AiServiceError("down"));
    expect(result.code).toBe("SERVICE_UNAVAILABLE");
  });

  it("maps unknown errors to INTERNAL_SERVER_ERROR", () => {
    const result = transformTRPCError(new Error("boom"));
    expect(result.code).toBe("INTERNAL_SERVER_ERROR");
  });

  it("preserves original AppError as cause", () => {
    const err = new TaskNotFoundError("abc");
    const result = transformTRPCError(err);
    expect(result.cause).toBe(err);
  });
});

describe("createTRPCErrorFormatter", () => {
  const logger = silentLogger();
  const formatter = createTRPCErrorFormatter(logger);

  it("augments shape with appError and requestId", () => {
    const trpcErr = new TRPCError({
      code: "NOT_FOUND",
      message: "not found",
      cause: new TaskNotFoundError("abc"),
    });

    const result = formatter({
      error: trpcErr,
      shape: { data: {} },
    });

    expect(result.data).toHaveProperty("appError");
    expect(result.data.appError).toEqual(expect.objectContaining({ code: "TASK_NOT_FOUND" }));
    expect(result.data).toHaveProperty("requestId");
  });

  it("maps BAD_REQUEST TRPCError without AppError cause to VALIDATION_ERROR", () => {
    const trpcErr = new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid UUID",
    });

    const result = formatter({ error: trpcErr, shape: { data: {} } });

    expect(result.data.appError.code).toBe("VALIDATION_ERROR");
  });

  it("handles shape without data object", () => {
    const trpcErr = new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "x" });

    const result = formatter({ error: trpcErr, shape: { data: "string" } });

    expect(result.data).toHaveProperty("appError");
  });

  it("does not double-suffix NOT_FOUND TRPCError messages without AppError cause", () => {
    const trpcErr = new TRPCError({ code: "NOT_FOUND", message: "Task not found" });

    const result = formatter({ error: trpcErr, shape: { data: {} } });

    expect(result.data.appError.code).toBe("NOT_FOUND");
    expect(result.data.appError.message).toBe("Task not found");
    expect(result.data.appError.message).not.toContain("not found not found");
  });

  it("formats default bare NOT_FOUND TRPCError cleanly as Resource not found", () => {
    const trpcErr = new TRPCError({ code: "NOT_FOUND" });

    const result = formatter({ error: trpcErr, shape: { data: {} } });

    expect(result.data.appError.code).toBe("NOT_FOUND");
    expect(result.data.appError.message).toBe("Resource not found");
  });

  it("preserves arbitrary NOT_FOUND TRPCError messages verbatim", () => {
    const trpcErr = new TRPCError({
      code: "NOT_FOUND",
      message: 'No "query"-procedure on path "unknown"',
    });

    const result = formatter({ error: trpcErr, shape: { data: {} } });

    expect(result.data.appError.code).toBe("NOT_FOUND");
    expect(result.data.appError.message).toBe('No "query"-procedure on path "unknown"');
  });

  it("sanitizes non-operational 5xx tRPC errors in production while preserving operational 5xx messages", () => {
    const rawErr = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "password authentication failed for user postgres",
      cause: new Error("password authentication failed for user postgres"),
    });

    const sanitized = formatter({
      error: rawErr,
      shape: { message: rawErr.message, data: {} },
    });

    expect(sanitized.message).toBe("Internal server error");
    expect(sanitized.data.appError.message).toBe("Internal server error");
    expect(sanitized.data.appError.details).toBeUndefined();

    const operationalErr = new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Gemini temporarily overloaded",
      cause: new AiServiceError("Gemini temporarily overloaded"),
    });

    const operational = formatter({
      error: operationalErr,
      shape: { message: operationalErr.message, data: {} },
    });

    expect(operational.message).toBe("Gemini temporarily overloaded");
    expect(operational.data.appError.message).toBe("Gemini temporarily overloaded");
  });

  it("strips tRPC shape.data.stack when includeStack is false and preserves it when true", () => {
    const rawErr = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "secret connection string leaked",
      cause: new Error("secret connection string leaked"),
    });

    const prodResult = formatter({
      error: rawErr,
      shape: {
        message: rawErr.message,
        data: { code: "INTERNAL_SERVER_ERROR", stack: "TRPCError: secret\n at foo.ts:1" },
      },
    });
    expect(prodResult.data).not.toHaveProperty("stack");

    const devFormatter = createTRPCErrorFormatter(logger, { includeStack: true });
    const devResult = devFormatter({
      error: rawErr,
      shape: {
        message: rawErr.message,
        data: { code: "INTERNAL_SERVER_ERROR", stack: "TRPCError: secret\n at foo.ts:1" },
      },
    });
    expect(devResult.data.stack).toContain("TRPCError: secret");
  });

  it("keeps 4xx tRPC transport errors like PAYLOAD_TOO_LARGE as client errors without 500 redaction", () => {
    const payloadErr = new TRPCError({
      code: "PAYLOAD_TOO_LARGE",
      message: "Payload too large",
    });

    const result = formatter({
      error: payloadErr,
      shape: { message: payloadErr.message, data: { code: "PAYLOAD_TOO_LARGE", httpStatus: 413 } },
    });

    expect(result.message).toBe("Payload too large");
    expect(result.data.appError.code).toBe("VALIDATION_ERROR");
    expect(result.data.appError.message).toBe("Payload too large");
  });

  it("redacts credentials from operational 5xx tRPC errors in production", () => {
    const geminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    const aiErr = new AiServiceError(`Upstream rejected ${geminiKey}`);
    const trpcErr = transformTRPCError(aiErr);

    expect(trpcErr.code).toBe("SERVICE_UNAVAILABLE");
    expect(trpcErr.message).toBe("Upstream rejected [redacted]");
    expect(trpcErr.message).not.toContain(geminiKey);

    const formatted = formatter({
      error: trpcErr,
      shape: { message: `Upstream rejected ${geminiKey}`, data: {} },
    });
    expect(formatted.message).toBe("Upstream rejected [redacted]");
    expect(formatted.data.appError.message).toBe("Upstream rejected [redacted]");
    expect(JSON.stringify(formatted)).not.toContain(geminiKey);
  });
});
