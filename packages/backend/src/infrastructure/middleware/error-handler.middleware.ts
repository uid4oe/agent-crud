import { TRPCError } from "@trpc/server";
import type { NextFunction, Request, Response } from "express";
import {
  AiRateLimitedError,
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  redactSecrets,
  redactStructuredValue,
  UnauthorizedError,
  ValidationError,
  wrapError,
} from "../../domain/index.js";
import type { Logger } from "../logging/index.js";
import { getRequestId } from "./request-context.js";

interface ErrorHandlerOptions {
  includeStack?: boolean;
}

function serializeRedactedAppError(
  appError: AppError,
  options: { includeStack: boolean },
): ReturnType<AppError["toJSON"]> {
  const serialized = appError.toJSON(options);
  return {
    ...serialized,
    message: redactSecrets(serialized.message),
    details:
      serialized.details !== undefined ? redactStructuredValue(serialized.details) : undefined,
    stack: serialized.stack !== undefined ? redactSecrets(serialized.stack) : undefined,
  };
}

export function createErrorHandlerMiddleware(logger: Logger, options: ErrorHandlerOptions = {}) {
  const includeStack = options.includeStack ?? false;

  return (err: Error, _req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      return next(err);
    }

    const requestId = getRequestId();
    const requestLogger = requestId ? logger.child({ requestId }) : logger;

    const appError = AppError.isAppError(err) ? err : wrapError(err);

    if (appError.httpStatus >= 500) {
      requestLogger.error("Server error occurred", err, {
        code: appError.code,
        details: appError.details,
      });
    } else {
      requestLogger.warn("Client error occurred", {
        code: appError.code,
        message: appError.message,
        details: appError.details,
      });
    }

    res.status(appError.httpStatus).json({
      error: serializeRedactedAppError(appError, { includeStack }),
      requestId,
    });
  };
}

/**
 * Convert domain AppErrors (or unknown errors) into TRPCErrors with accurate codes.
 */
export function transformTRPCError(error: unknown): TRPCError {
  if (error instanceof TRPCError) {
    if (error.code === "INTERNAL_SERVER_ERROR" && AppError.isAppError(error.cause)) {
      return transformTRPCError(error.cause);
    }
    const redactedMessage = redactSecrets(error.message);
    if (redactedMessage !== error.message) {
      return new TRPCError({
        code: error.code,
        message: redactedMessage,
        cause: error.cause,
      });
    }
    return error;
  }

  const appError = AppError.isAppError(error) ? error : wrapError(error);

  const codeMap: Record<number, TRPCError["code"]> = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    409: "CONFLICT",
    429: "TOO_MANY_REQUESTS",
    500: "INTERNAL_SERVER_ERROR",
    502: "BAD_GATEWAY",
    503: "SERVICE_UNAVAILABLE",
  };

  const trpcCode = codeMap[appError.httpStatus] || "INTERNAL_SERVER_ERROR";

  return new TRPCError({
    code: trpcCode,
    message: redactSecrets(appError.message),
    cause: appError,
  });
}

function appErrorFromTRPCError(error: TRPCError): AppError {
  if (AppError.isAppError(error.cause)) {
    return error.cause;
  }

  switch (error.code) {
    case "BAD_REQUEST":
    case "PARSE_ERROR":
    case "PAYLOAD_TOO_LARGE":
    case "METHOD_NOT_SUPPORTED":
    case "UNSUPPORTED_MEDIA_TYPE":
    case "UNPROCESSABLE_CONTENT":
    case "PRECONDITION_FAILED":
      return new ValidationError(error.message);
    case "NOT_FOUND": {
      const msg = error.message?.trim();
      if (!msg || msg === "NOT_FOUND") {
        return new NotFoundError("Resource");
      }
      return new AppError("NOT_FOUND", msg);
    }
    case "UNAUTHORIZED":
      return new UnauthorizedError(error.message);
    case "FORBIDDEN":
      return new ForbiddenError(error.message);
    case "CONFLICT":
      return new ConflictError(error.message);
    case "TOO_MANY_REQUESTS":
      return new AiRateLimitedError();
    default:
      return wrapError(error.cause || error);
  }
}

/**
 * Create a tRPC error formatter that logs and attaches structured appError + requestId.
 */
export function createTRPCErrorFormatter(logger: Logger, options: ErrorHandlerOptions = {}) {
  const includeStack = options.includeStack ?? false;

  return <TData, TShape extends { data: TData; message?: string }>({
    error,
    shape,
  }: {
    error: TRPCError;
    shape: TShape;
  }) => {
    const requestId = getRequestId();
    const requestLogger = requestId ? logger.child({ requestId }) : logger;

    const appError = appErrorFromTRPCError(error);

    if (appError.httpStatus >= 500) {
      requestLogger.error("tRPC server error", error, {
        code: appError.code,
        trpcCode: error.code,
      });
    } else {
      requestLogger.warn("tRPC client error", {
        code: appError.code,
        trpcCode: error.code,
        message: error.message,
      });
    }

    const rawShapeData =
      typeof shape.data === "object" && shape.data !== null
        ? (shape.data as Record<string, unknown>)
        : {};
    const shapeData =
      !includeStack && "stack" in rawShapeData
        ? Object.fromEntries(Object.entries(rawShapeData).filter(([key]) => key !== "stack"))
        : typeof rawShapeData.stack === "string"
          ? { ...rawShapeData, stack: redactSecrets(rawShapeData.stack) }
          : rawShapeData;

    const serializedAppError = serializeRedactedAppError(appError, { includeStack });
    const shouldSanitize = !appError.isOperational && appError.httpStatus >= 500 && !includeStack;
    const sanitizedShape =
      "message" in shape && typeof shape.message === "string"
        ? {
            ...shape,
            message: shouldSanitize ? serializedAppError.message : redactSecrets(shape.message),
          }
        : shape;

    return {
      ...sanitizedShape,
      data: {
        ...shapeData,
        appError: serializedAppError,
        requestId,
      } as (TData extends object ? TData : Record<string, unknown>) & {
        appError: ReturnType<AppError["toJSON"]>;
        requestId: string | undefined;
      },
    };
  };
}
