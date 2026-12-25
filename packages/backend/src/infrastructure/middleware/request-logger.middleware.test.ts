import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../logging/index.js";
import { getRequestId } from "./request-context.js";
import { createRequestLoggerMiddleware } from "./request-logger.middleware.js";

function mockRequest(overrides: Partial<Request> = {}): Request {
  return {
    path: "/trpc/task.list",
    method: "GET",
    query: {},
    headers: {},
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" },
    ...overrides,
  } as unknown as Request;
}

function mockResponse(
  statusCode = 200,
): Response & EventEmitter & { _headers: Record<string, string> } {
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  return Object.assign(emitter, {
    statusCode,
    _headers: headers,
    setHeader: vi.fn((name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    }),
  }) as unknown as Response & EventEmitter & { _headers: Record<string, string> };
}

describe("createRequestLoggerMiddleware", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("propagates existing x-request-id header and binds request context", () => {
    const logger = createLogger({ level: "info", format: "json", enabled: true });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest({ headers: { "x-request-id": "req-custom-123" } });
    const res = mockResponse(200);
    let capturedRequestId: string | undefined;

    mw(req, res, () => {
      capturedRequestId = getRequestId();
    });

    expect(res._headers["x-request-id"]).toBe("req-custom-123");
    expect(capturedRequestId).toBe("req-custom-123");

    const startEntry = JSON.parse(logSpy.mock.calls[0][0] as string);
    expect(startEntry.message).toBe("Request started");
    expect(startEntry.context.requestId).toBe("req-custom-123");
  });

  it("generates a UUID x-request-id when header is absent", () => {
    const logger = createLogger({ enabled: false });
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest();
    const res = mockResponse(200);
    mw(req, res, () => {});

    expect(res._headers["x-request-id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it("replaces malformed or oversized x-request-id headers with a fresh UUID", () => {
    const logger = createLogger({ enabled: false });
    const mw = createRequestLoggerMiddleware(logger);
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    for (const badId of ["bad\r\nX-Injected: 1", "has spaces", "a".repeat(129), "semi;colon"]) {
      const req = mockRequest({ headers: { "x-request-id": badId } });
      const res = mockResponse(200);
      mw(req, res, () => {});
      expect(res._headers["x-request-id"]).toMatch(uuidRe);
      expect(res._headers["x-request-id"]).not.toBe(badId);
    }
  });

  it("does not log raw req.query payloads", () => {
    const logger = createLogger({ level: "info", format: "json", enabled: true });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest({
      path: "/trpc/note.search",
      query: { input: '{"json":{"query":"sensitive-secret-query"}}' },
    });
    const res = mockResponse(200);
    mw(req, res, () => {});

    const rawLog = logSpy.mock.calls[0][0] as string;
    const startEntry = JSON.parse(rawLog);
    expect(startEntry.context.query).toBeUndefined();
    expect(rawLog).not.toContain("sensitive-secret-query");
  });

  it("logs real non-zero duration when response finishes", async () => {
    const logger = createLogger({ level: "info", format: "json", enabled: true });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest({ path: "/health", method: "GET" });
    const res = mockResponse(200);

    mw(req, res, () => {});
    await new Promise((resolve) => setTimeout(resolve, 15));
    res.emit("finish");

    expect(logSpy).toHaveBeenCalledTimes(2);
    const completedEntry = JSON.parse(logSpy.mock.calls[1][0] as string);
    expect(completedEntry.message).toBe("Request completed");
    expect(completedEntry.context.status).toBe(200);
    expect(completedEntry.context.duration).toBeGreaterThan(0);
  });

  it("logs completed 4xx/5xx responses at warn level", async () => {
    const logger = createLogger({ level: "info", format: "json", enabled: true });
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest({ path: "/trpc/task.delete", method: "POST" });
    const res = mockResponse(404);

    mw(req, res, () => {});
    await new Promise((resolve) => setTimeout(resolve, 10));
    res.emit("finish");

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const completedEntry = JSON.parse(warnSpy.mock.calls[0][0] as string);
    expect(completedEntry.level).toBe("warn");
    expect(completedEntry.context.status).toBe(404);
    expect(completedEntry.context.duration).toBeGreaterThan(0);
  });

  it("sanitizes control characters, CR/LF, and ANSI sequences in path and userAgent before logging", () => {
    const logger = createLogger({ level: "info", format: "json", enabled: true });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const mw = createRequestLoggerMiddleware(logger);

    const req = mockRequest({
      path: "/trpc/task.list\r\nFAKE\x1b[31mRED\x1b[0m",
      headers: {
        "user-agent": "EvilBot/1.0\r\nINFO forged\x1b[2J\u0000",
      },
    });
    const res = mockResponse(200);

    mw(req, res, () => {});
    res.emit("finish");

    const startEntry = JSON.parse(logSpy.mock.calls[0][0] as string);
    const completedEntry = JSON.parse(logSpy.mock.calls[1][0] as string);

    expect(startEntry.context.path).toBe("/trpc/task.list  FAKERED");
    expect(completedEntry.context.path).toBe("/trpc/task.list  FAKERED");
    expect(startEntry.context.userAgent).toBe("EvilBot/1.0  INFO forged");
    expect(startEntry.context.userAgent).not.toContain("\n");
    expect(startEntry.context.userAgent).not.toContain("\r");
    expect(startEntry.context.userAgent).not.toContain("\u001b");
    expect(startEntry.context.userAgent).not.toContain("\u0000");
  });
});
