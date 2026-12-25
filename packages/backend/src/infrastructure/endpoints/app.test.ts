import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type {
  ConversationService,
  GoalService,
  NoteService,
  TaskService,
} from "../../domain/index.js";
import type { Config, Container } from "../config/types.js";
import { HealthCheckRegistry } from "../health/index.js";
import { createLogger } from "../logging/index.js";
import { RateLimiter } from "../middleware/index.js";
import { createApp, isAllowedWebSocketOrigin, resolveWSClientKey } from "./app.js";

function makeTestContainer(
  serverOverrides: Partial<Config["server"]> = {},
  rateLimitOverrides: Partial<Config["rateLimit"]> = {},
): Container {
  const logger = createLogger({ enabled: false });
  const rateLimitConfig: Config["rateLimit"] = {
    enabled: false,
    windowMs: 45_000,
    maxRequests: 100,
    ...rateLimitOverrides,
  };
  const rateLimiter = new RateLimiter({
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.maxRequests,
    enabled: rateLimitConfig.enabled,
  });
  const healthCheckRegistry = new HealthCheckRegistry(logger, "1.0.0", { exposeDetails: false });

  const config: Config = {
    env: "production",
    server: {
      port: 0,
      host: "127.0.0.1",
      corsOrigins: ["http://localhost:5173"],
      trustProxy: false,
      ...serverOverrides,
    },
    database: { url: "postgres://localhost:5432/test", poolSize: 5, ssl: false },
    gemini: { apiKey: "test-key", model: "gemini-2.5-flash-lite", routerModel: undefined },
    langfuse: { enabled: false, secretKey: undefined, publicKey: undefined, baseUrl: undefined },
    logging: { level: "error", format: "json" },
    rateLimit: rateLimitConfig,
  };

  return {
    config,
    logger,
    db: {} as Container["db"],
    rateLimiter,
    healthCheckRegistry,
    taskRepository: {} as Container["taskRepository"],
    conversationRepository: {} as Container["conversationRepository"],
    messageRepository: {} as Container["messageRepository"],
    noteRepository: {} as Container["noteRepository"],
    goalRepository: {} as Container["goalRepository"],
    aiAgent: {} as Container["aiAgent"],
    taskService: {
      list: vi.fn().mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 }),
      create: vi.fn(),
    } as unknown as TaskService,
    noteService: {} as NoteService,
    goalService: {} as GoalService,
    conversationService: {} as ConversationService,
    shutdown: async () => {
      rateLimiter.destroy();
    },
  };
}

describe("isAllowedWebSocketOrigin", () => {
  it("permits non-browser clients without an Origin header", () => {
    expect(isAllowedWebSocketOrigin(undefined, ["http://localhost:5173"])).toBe(true);
  });

  it("permits matching origins normalized for case and trailing slash", () => {
    expect(isAllowedWebSocketOrigin("http://localhost:5173", ["http://localhost:5173"])).toBe(true);
    expect(isAllowedWebSocketOrigin("HTTP://LOCALHOST:5173", ["http://localhost:5173/"])).toBe(
      true,
    );
  });

  it("rejects cross-origin, null, spoofed subdomain, and malformed origins when restricted", () => {
    const allowed = ["http://localhost:5173"];
    expect(isAllowedWebSocketOrigin("http://evil.example", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("https://localhost:5173", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("http://localhost:5173.evil.example", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("null", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("data:text/html,evil", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("http://localhost:5173/path", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("http://user:pass@localhost:5173", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("ws://localhost:5173", allowed)).toBe(false);
    expect(isAllowedWebSocketOrigin("", allowed)).toBe(false);
  });

  it("permits any origin when CORS allowlist contains wildcard *", () => {
    expect(isAllowedWebSocketOrigin("https://any-site.example", ["*"])).toBe(true);
  });
});

describe("WebSocketServer CSWSH origin enforcement", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it("rejects cross-origin WS upgrades and allows permitted or no-Origin upgrades", async () => {
    const server = createServer();
    const wss = new WebSocketServer({
      server,
      path: "/trpc",
      verifyClient: ({ req }: { req: IncomingMessage }) =>
        isAllowedWebSocketOrigin(req.headers.origin, ["http://localhost:5173"]),
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    cleanups.push(async () => {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    // Cross-origin upgrade must fail
    const rejectedStatus = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/trpc`, {
        headers: { Origin: "https://attacker.example" },
      });
      ws.on("error", () => {});
      ws.on("unexpected-response", (_req, res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      ws.on("open", () => {
        ws.close();
        reject(new Error("Cross-origin WebSocket unexpectedly opened"));
      });
    });
    expect(rejectedStatus).toBe(401);

    // Allowed Origin succeeds
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/trpc`, {
        headers: { Origin: "http://localhost:5173" },
      });
      ws.on("open", () => {
        ws.close();
        resolve();
      });
      ws.on("error", reject);
    });

    // Non-browser client without Origin header succeeds
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/trpc`);
      ws.on("open", () => {
        ws.close();
        resolve();
      });
      ws.on("error", reject);
    });
  });
});

describe("resolveWSClientKey", () => {
  it("ignores X-Forwarded-For when trustProxy is false", () => {
    const req = {
      headers: { "x-forwarded-for": "203.0.113.10" },
      socket: { remoteAddress: "172.18.0.5" },
    } as unknown as IncomingMessage;

    expect(resolveWSClientKey(req, false)).toBe("172.18.0.5");
  });

  it("extracts real peer IP behind N trusted proxy hops without trusting spoofed left entries", () => {
    const req = {
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.50" },
      socket: { remoteAddress: "172.18.0.5" },
    } as unknown as IncomingMessage;

    expect(resolveWSClientKey(req, 1)).toBe("203.0.113.50");
    expect(resolveWSClientKey(req, 2)).toBe("1.2.3.4");
    expect(resolveWSClientKey(req, true)).toBe("1.2.3.4");
  });

  it("falls back to remoteAddress when X-Forwarded-For is absent", () => {
    const req = {
      headers: {},
      socket: { remoteAddress: "10.0.0.4" },
    } as unknown as IncomingMessage;

    expect(resolveWSClientKey(req, 1)).toBe("10.0.0.4");
    expect(resolveWSClientKey(req, true)).toBe("10.0.0.4");
  });
});

describe("createApp HTTP security invariants", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function startTestApp(
    serverOverrides: Partial<Config["server"]> = {},
    rateLimitOverrides: Partial<Config["rateLimit"]> = {},
  ) {
    const container = makeTestContainer(serverOverrides, rateLimitOverrides);
    const { app, createWSContext, cleanup } = createApp(container);
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    cleanups.push(async () => {
      cleanup();
      await container.shutdown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    return { app, port, createWSContext };
  }

  it("sets security headers, disables x-powered-by, configures trust proxy, and uses safe explicit CORS", async () => {
    const { app, port, createWSContext } = await startTestApp({
      corsOrigins: ["http://localhost:5173/"],
      trustProxy: 1,
    });

    expect(app.get("trust proxy")).toBe(1);

    const res = await fetch(`http://127.0.0.1:${port}/health/live`, {
      headers: { Origin: "http://localhost:5173" },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()");
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");

    const wsCtx = createWSContext({
      req: {
        headers: { "x-forwarded-for": "9.9.9.9, 198.51.100.2" },
        socket: { remoteAddress: "172.18.0.2" },
      } as unknown as IncomingMessage,
      res: {} as never,
      info: {} as never,
    });
    expect(wsCtx.clientKey).toBe("198.51.100.2");
  });

  it("never reflects arbitrary origins with credentials when CORS_ORIGINS includes *", async () => {
    const { port } = await startTestApp({ corsOrigins: ["*"] });

    const res = await fetch(`http://127.0.0.1:${port}/health/live`, {
      headers: { Origin: "https://untrusted.example" },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("rejects oversized tRPC request bodies exceeding 256 KiB", async () => {
    const { port } = await startTestApp();
    const oversizedPayload = JSON.stringify({ title: "x", content: "A".repeat(300 * 1024) });

    const res = await fetch(`http://127.0.0.1:${port}/trpc/note.create`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversizedPayload,
    });

    expect(res.status).toBe(413);
    const body = (await res.json()) as {
      error?: { message?: string; data?: { stack?: string; appError?: { code?: string } } };
    };
    expect(body.error?.message).not.toBe("Internal server error");
    expect(body.error?.data?.stack).toBeUndefined();
    expect(body.error?.data?.appError?.code).toBe("VALIDATION_ERROR");
  });

  it("redacts non-operational 5xx message and strips tRPC stack trace in production mode", async () => {
    const container = makeTestContainer();
    vi.mocked(container.taskService.list).mockRejectedValueOnce(
      new Error("postgres://admin:supersecret@db:5432/prod"),
    );
    const { app, cleanup } = createApp(container);
    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    cleanups.push(async () => {
      cleanup();
      await container.shutdown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const res = await fetch(`http://127.0.0.1:${port}/trpc/task.list`);
    expect(res.status).toBe(500);
    const body = (await res.json()) as {
      error?: {
        message?: string;
        data?: { stack?: string; appError?: { message?: string; details?: unknown } };
      };
    };
    expect(body.error?.message).toBe("Internal server error");
    expect(body.error?.data?.stack).toBeUndefined();
    expect(body.error?.data?.appError?.message).toBe("Internal server error");
    expect(body.error?.data?.appError?.details).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("supersecret");
  });

  it("sets Cache-Control: no-store on /trpc and returns 400 without stack trace on malformed JSON", async () => {
    const { port } = await startTestApp();

    const okRes = await fetch(`http://127.0.0.1:${port}/trpc/task.list`);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");

    const badJsonRes = await fetch(`http://127.0.0.1:${port}/trpc/task.create`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-valid-json",
    });
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("cache-control")).toBe("no-store");
    const badJsonBody = (await badJsonRes.json()) as {
      error?: { data?: { stack?: string; appError?: { code?: string; stack?: string } } };
    };
    expect(badJsonBody.error?.data?.stack).toBeUndefined();
    expect(badJsonBody.error?.data?.appError?.stack).toBeUndefined();
    expect(badJsonBody.error?.data?.appError?.code).toBe("VALIDATION_ERROR");
  });

  it("returns JSON 404 for unknown routes instead of Express HTML", async () => {
    const { port } = await startTestApp();

    const res = await fetch(`http://127.0.0.1:${port}/does-not-exist`);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  it("omits malformed CORS_ORIGINS entries instead of retaining them verbatim", async () => {
    const { port } = await startTestApp({
      corsOrigins: ["not-a-url", "http://localhost:5173/path", "https://valid.example"],
    });

    const malformedRes = await fetch(`http://127.0.0.1:${port}/health/live`, {
      headers: { Origin: "not-a-url" },
    });
    expect(malformedRes.headers.get("access-control-allow-origin")).toBeNull();

    const validRes = await fetch(`http://127.0.0.1:${port}/health/live`, {
      headers: { Origin: "https://valid.example" },
    });
    expect(validRes.headers.get("access-control-allow-origin")).toBe("https://valid.example");
  });

  it("rate limits /health and /health/ready while leaving /health/live unthrottled", async () => {
    const { port } = await startTestApp({}, { enabled: true, windowMs: 60_000, maxRequests: 2 });

    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/health/ready`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(429);
    expect((await fetch(`http://127.0.0.1:${port}/health/ready`)).status).toBe(429);

    // Liveness probe stays unthrottled even after rate limit exhaustion
    expect((await fetch(`http://127.0.0.1:${port}/health/live`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/health/live`)).status).toBe(200);
  });
});
