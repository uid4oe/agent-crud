import { initTRPC, TRPCError } from "@trpc/server";
import { AiRateLimitedError, AppError } from "../../domain/index.js";
import { createLogger, type Logger } from "../logging/index.js";
import {
  createTRPCErrorFormatter,
  type RateLimiter,
  transformTRPCError,
} from "../middleware/index.js";

export interface TRPCContext {
  clientKey?: string;
  logger?: Logger;
  aiRateLimiter?: RateLimiter;
  includeErrorStack?: boolean;
}

const fallbackLogger = createLogger({ level: "warn", enabled: false });

const t = initTRPC.context<TRPCContext>().create({
  errorFormatter({ error, shape, ctx }) {
    const formatter = createTRPCErrorFormatter(ctx?.logger ?? fallbackLogger, {
      includeStack: ctx?.includeErrorStack ?? false,
    });
    return formatter({ error, shape });
  },
});

const errorTransformMiddleware = t.middleware(async ({ next }) => {
  try {
    const result = await next();
    if (!result.ok) {
      const cause =
        result.error.code === "INTERNAL_SERVER_ERROR" && result.error.cause
          ? result.error.cause
          : result.error;
      if (AppError.isAppError(cause)) {
        throw transformTRPCError(cause);
      }
    }
    return result;
  } catch (error) {
    throw transformTRPCError(error);
  }
});

const aiRateLimitMiddleware = t.middleware(async ({ ctx, next }) => {
  if (ctx.aiRateLimiter) {
    const key = ctx.clientKey ?? "unknown";
    const check = ctx.aiRateLimiter.check(key);
    if (!check.allowed) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: ctx.aiRateLimiter.message,
        cause: new AiRateLimitedError(check.retryAfter),
      });
    }
  }
  return next();
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure.use(errorTransformMiddleware);
export const aiProcedure = publicProcedure.use(aiRateLimitMiddleware);
