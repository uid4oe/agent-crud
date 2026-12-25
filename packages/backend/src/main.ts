import type { IncomingMessage } from "node:http";
import { applyWSSHandler } from "@trpc/server/adapters/ws";
import { WebSocket, WebSocketServer } from "ws";
import { shutdownLangfuse } from "./infrastructure/adapters/observability/index.js";
import { getConfig } from "./infrastructure/config/config.js";
import { createContainer } from "./infrastructure/config/container.js";
import { isMainModule } from "./infrastructure/config/is-main-module.js";
import {
  createApp,
  isAllowedWebSocketOrigin,
  MAX_TRPC_BODY_BYTES,
} from "./infrastructure/endpoints/app.js";

export type {
  AgentTrace,
  AgentTraceDomain,
  AgentTraceToolAccess,
  AgentTraceToolCall,
  AgentTraceToolStatus,
} from "./domain/index.js";
export type { AppRouter } from "./infrastructure/endpoints/app.js";

interface ProcessHandlers {
  onSigterm: () => void;
  onSigint: () => void;
  onUncaughtException: (error: Error) => void;
  onUnhandledRejection: (reason: unknown) => void;
}

let activeProcessHandlers: ProcessHandlers | null = null;

function unregisterProcessHandlers(expected?: ProcessHandlers): void {
  if (!activeProcessHandlers) return;
  if (expected && activeProcessHandlers !== expected) return;
  process.off("SIGTERM", activeProcessHandlers.onSigterm);
  process.off("SIGINT", activeProcessHandlers.onSigint);
  process.off("uncaughtException", activeProcessHandlers.onUncaughtException);
  process.off("unhandledRejection", activeProcessHandlers.onUnhandledRejection);
  activeProcessHandlers = null;
}

export const MAX_WS_CONNECTIONS = 100;

interface StartOptions {
  maxWsConnections?: number;
}

export async function start(options: StartOptions = {}) {
  const config = getConfig();
  const container = createContainer(config);
  const { logger } = container;
  const maxWsConnections = options.maxWsConnections ?? MAX_WS_CONNECTIONS;

  const { app, appRouter, createWSContext, cleanup } = createApp(container);

  const server = app.listen(config.server.port, config.server.host, () => {
    logger.info("Server started", {
      url: `http://${config.server.host}:${config.server.port}`,
      env: config.env,
      healthCheck: `http://${config.server.host}:${config.server.port}/health`,
    });
  });

  const wss = new WebSocketServer({
    server,
    path: "/trpc",
    maxPayload: MAX_TRPC_BODY_BYTES,
    verifyClient: (
      { req }: { req: IncomingMessage },
      done: (res: boolean, code?: number, message?: string) => void,
    ) => {
      if (wss.clients.size >= maxWsConnections) {
        logger.warn("Rejected WebSocket upgrade: max concurrent connections reached", {
          activeConnections: wss.clients.size,
          maxConnections: maxWsConnections,
        });
        done(false, 503, "Too many concurrent WebSocket connections");
        return;
      }
      const allowed = isAllowedWebSocketOrigin(req.headers.origin, config.server.corsOrigins);
      if (!allowed) {
        logger.warn("Rejected WebSocket upgrade from disallowed origin", {
          origin: req.headers.origin,
        });
        done(false, 403, "Origin not allowed");
        return;
      }
      done(true);
    },
  });
  const wssHandler = applyWSSHandler({
    wss,
    router: appRouter,
    createContext: createWSContext,
  });

  logger.info("WebSocket server started for tRPC subscriptions", { path: "/trpc" });

  let shuttingDown = false;

  const handlers: ProcessHandlers = {
    onSigterm: () => void shutdown("SIGTERM"),
    onSigint: () => void shutdown("SIGINT"),
    onUncaughtException: (error: Error) => {
      logger.error("Uncaught exception", error);
      void shutdown("uncaughtException");
    },
    onUnhandledRejection: (reason: unknown) => {
      if (reason instanceof Error) {
        logger.error("Unhandled rejection", reason);
      } else {
        logger.error("Unhandled rejection", undefined, { reason: String(reason) });
      }
    },
  };

  const cleanupAll = () => {
    unregisterProcessHandlers(handlers);
    cleanup();
  };

  async function shutdown(signal: string) {
    if (shuttingDown) {
      logger.warn("Shutdown already in progress, ignoring signal", { signal });
      return;
    }
    shuttingDown = true;

    logger.info("Shutdown signal received", { signal });

    const forceTimer = setTimeout(() => {
      logger.warn("Forced shutdown after timeout");
      process.exit(1);
    }, 30_000);
    forceTimer.unref();

    wssHandler.broadcastReconnectNotification();
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.close(1001, "Server shutting down");
      } else {
        client.terminate();
      }
    }
    const wsTerminateTimer = setTimeout(() => {
      for (const client of wss.clients) {
        client.terminate();
      }
    }, 1_000);
    wsTerminateTimer.unref();
    wss.close(() => {
      clearTimeout(wsTerminateTimer);
    });

    server.close(async () => {
      clearTimeout(wsTerminateTimer);
      logger.info("HTTP server closed");

      try {
        cleanupAll();
        await container.shutdown();
        await shutdownLangfuse();
        clearTimeout(forceTimer);
        logger.info("Graceful shutdown complete");
        process.exit(0);
      } catch (error) {
        clearTimeout(forceTimer);
        if (error instanceof Error) {
          logger.error("Error during shutdown", error);
        } else {
          logger.error("Error during shutdown", undefined, { error: String(error) });
        }
        process.exit(1);
      }
    });
    server.closeIdleConnections?.();
  }

  unregisterProcessHandlers();
  activeProcessHandlers = handlers;
  process.on("SIGTERM", handlers.onSigterm);
  process.on("SIGINT", handlers.onSigint);
  process.on("uncaughtException", handlers.onUncaughtException);
  process.on("unhandledRejection", handlers.onUnhandledRejection);

  return { server, wss, container, cleanup: cleanupAll };
}

if (isMainModule(import.meta.url)) {
  start().catch((error) => {
    console.error("Failed to start application:", error);
    process.exit(1);
  });
}
