import type { IncomingMessage } from "node:http";
import {
  type CreateExpressContextOptions,
  createExpressMiddleware,
} from "@trpc/server/adapters/express";
import type { CreateWSSContextFnOptions } from "@trpc/server/adapters/ws";
import cors from "cors";
import type { Express } from "express";
import express from "express";
import { normalizeOrigin } from "../config/config.js";
import type { Container } from "../config/types.js";
import {
  createErrorHandlerMiddleware,
  createRequestLoggerMiddleware,
  RateLimiter,
  RateLimitPresets,
} from "../middleware/index.js";
import {
  createAgentRouter,
  createGoalRouter,
  createNoteRouter,
  createTaskRouter,
  router,
  type TRPCContext,
} from "./index.js";

export const MAX_TRPC_BODY_BYTES = 256 * 1024;

/**
 * Validate WebSocket upgrade Origin against configured CORS allowlist to prevent CSWSH.
 * Non-browser clients without an Origin header are permitted.
 */
export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  corsOrigins: readonly string[],
): boolean {
  if (origin === undefined) {
    return true;
  }
  if (corsOrigins.includes("*")) {
    return true;
  }
  const normalized = normalizeOrigin(origin);
  if (!normalized) {
    return false;
  }
  return corsOrigins.some((allowed) => normalizeOrigin(allowed) === normalized);
}

/**
 * Extract the WebSocket client IP key, honoring X-Forwarded-For only when TRUST_PROXY is enabled.
 */
export function resolveWSClientKey(
  req: Pick<IncomingMessage, "headers" | "socket">,
  trustProxy: boolean | number,
): string {
  const remoteAddress = req.socket?.remoteAddress || "unknown";
  if (!trustProxy) {
    return remoteAddress;
  }

  const rawForwarded = req.headers["x-forwarded-for"];
  const headerValue = Array.isArray(rawForwarded) ? rawForwarded.join(",") : rawForwarded;
  if (!headerValue) {
    return remoteAddress;
  }

  const forwarded = headerValue
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (forwarded.length === 0) {
    return remoteAddress;
  }

  if (trustProxy === true) {
    return forwarded[0];
  }

  const hops = Math.max(1, Math.floor(trustProxy));
  const chain = [...forwarded, remoteAddress];
  const targetIndex = Math.max(0, chain.length - 1 - hops);
  return chain[targetIndex] || remoteAddress;
}

export function createApp(container: Container): {
  app: Express;
  appRouter: ReturnType<typeof createAppRouter>;
  createWSContext: (opts: CreateWSSContextFnOptions) => TRPCContext;
  cleanup: () => void;
} {
  const app = express();
  const includeErrorStack = container.config.env === "development";
  const trustProxy = container.config.server.trustProxy;

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  // CORS — never reflect arbitrary origins with credentials enabled
  const corsOrigins = container.config.server.corsOrigins;
  const allowsWildcard = corsOrigins.includes("*");
  const normalizedCorsOrigins = corsOrigins
    .map((origin) => normalizeOrigin(origin))
    .filter((origin): origin is string => origin !== null);
  app.use(
    cors({
      origin: allowsWildcard ? "*" : normalizedCorsOrigins,
      credentials: !allowsWildcard,
    }),
  );

  // Request logging
  app.use(createRequestLoggerMiddleware(container.logger));

  // Prevent caching of dynamic API responses
  app.use("/trpc", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Rate limiting
  const aiRateLimiter = new RateLimiter({
    ...RateLimitPresets.ai(),
    enabled: container.config.rateLimit.enabled,
    windowMs: container.config.rateLimit.windowMs,
  });

  if (container.config.rateLimit.enabled) {
    const rateLimitMiddleware = container.rateLimiter.middleware();
    app.use("/trpc", rateLimitMiddleware);
    app.use("/health", (req, res, next) => {
      if (req.path === "/live" || req.path === "/live/") {
        return next();
      }
      return rateLimitMiddleware(req, res, next);
    });
  }

  // Health check routes
  app.use(container.healthCheckRegistry.createRouter());

  // API routes
  const taskRouter = createTaskRouter(container.taskService);
  const noteRouter = createNoteRouter(container.noteService);
  const goalRouter = createGoalRouter(container.goalService);
  const agentRouter = createAgentRouter(container.conversationService);
  const appRouter = createAppRouter(taskRouter, noteRouter, goalRouter, agentRouter);

  const createExpressContext = ({ req }: CreateExpressContextOptions): TRPCContext => ({
    clientKey: req.ip || req.socket.remoteAddress || "unknown",
    logger: container.logger,
    aiRateLimiter,
    includeErrorStack,
  });

  const createWSContext = ({ req }: CreateWSSContextFnOptions): TRPCContext => ({
    clientKey: resolveWSClientKey(req, trustProxy),
    logger: container.logger,
    aiRateLimiter,
    includeErrorStack,
  });

  app.use(
    "/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext: createExpressContext,
      maxBodySize: MAX_TRPC_BODY_BYTES,
    }),
  );

  // Fallback JSON 404 for unknown routes
  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  // Error handling
  app.use(createErrorHandlerMiddleware(container.logger, { includeStack: includeErrorStack }));

  const cleanup = () => {
    aiRateLimiter.destroy();
  };

  return { app, appRouter, createWSContext, cleanup };
}

export function createAppRouter(
  taskRouter: ReturnType<typeof createTaskRouter>,
  noteRouter: ReturnType<typeof createNoteRouter>,
  goalRouter: ReturnType<typeof createGoalRouter>,
  agentRouter: ReturnType<typeof createAgentRouter>,
) {
  return router({
    task: taskRouter,
    note: noteRouter,
    goal: goalRouter,
    agent: agentRouter,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;
