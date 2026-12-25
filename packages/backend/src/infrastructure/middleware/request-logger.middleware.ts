import type { NextFunction, Request, Response } from "express";
import { sanitizeLogString } from "../../domain/index.js";
import type { Logger } from "../logging/index.js";
import { createRequestContext, runWithContext } from "./request-context.js";

export function createRequestLoggerMiddleware(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const rawHeader = req.headers["x-request-id"];
    const existingRequestId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const safePath = sanitizeLogString(req.path);
    const rawUserAgent = req.headers["user-agent"];
    const userAgentHeader = Array.isArray(rawUserAgent) ? rawUserAgent[0] : rawUserAgent;
    const safeUserAgent =
      userAgentHeader !== undefined ? sanitizeLogString(userAgentHeader) : undefined;
    const context = createRequestContext(safePath, req.method, existingRequestId);

    res.setHeader("x-request-id", context.requestId);

    const requestLogger = logger.child({ requestId: context.requestId });

    requestLogger.info("Request started", {
      method: context.method,
      path: context.path,
      userAgent: safeUserAgent,
      ip: req.ip || req.socket?.remoteAddress,
    });

    runWithContext(context, () => {
      res.on("finish", () => {
        const duration = Math.round((performance.now() - context.startTime) * 100) / 100;
        const level = res.statusCode >= 400 ? "warn" : "info";

        requestLogger[level]("Request completed", {
          method: context.method,
          path: context.path,
          status: res.statusCode,
          duration,
        });
      });

      next();
    });
  };
}
