import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "./types.js";

const REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;

const asyncLocalStorage = new AsyncLocalStorage<RequestContext>();

function sanitizeRequestId(value?: string): string | undefined {
  if (!value) return undefined;
  return REQUEST_ID_RE.test(value) ? value : undefined;
}

export function createRequestContext(
  path: string,
  method: string,
  existingRequestId?: string,
): RequestContext {
  return {
    requestId: sanitizeRequestId(existingRequestId) ?? randomUUID(),
    startTime: performance.now(),
    path,
    method,
  };
}

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
  return asyncLocalStorage.run(context, fn);
}

export function getRequestId(): string | undefined {
  return asyncLocalStorage.getStore()?.requestId;
}
