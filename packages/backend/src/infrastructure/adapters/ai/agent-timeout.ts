import { AiServiceError, createAbortError } from "../../../domain/index.js";

/**
 * Thrown when the agent exceeds its idle or total time budget.
 */
export class AgentTimeoutError extends AiServiceError {
  constructor(timeoutMs: number) {
    super(`Agent did not respond within ${timeoutMs}ms`, { timeoutMs });
    this.name = "AgentTimeoutError";
  }
}

/**
 * Wrap an async iterable with an idle timeout, an optional total call deadline,
 * and an optional AbortSignal for immediate cancellation.
 * Never deadlocks in `finally` when the underlying `iterator.next()` is hung.
 */
export async function* withTimeout<T>(
  source: AsyncIterable<T>,
  idleTimeoutMs: number,
  totalTimeoutMs?: number,
  signal?: AbortSignal,
): AsyncGenerator<T> {
  const iterator = source[Symbol.asyncIterator]();
  const totalDeadline = totalTimeoutMs !== undefined ? Date.now() + totalTimeoutMs : undefined;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let pendingNextPromise: Promise<IteratorResult<T>> | undefined;
  let finished = false;

  const clearWaiters = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (onAbort && signal) {
      signal.removeEventListener("abort", onAbort);
      onAbort = undefined;
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw createAbortError(signal);
      }

      let waitMs = idleTimeoutMs;
      let reportedTimeoutMs = idleTimeoutMs;

      if (totalDeadline !== undefined && totalTimeoutMs !== undefined) {
        const remainingTotalMs = totalDeadline - Date.now();
        if (remainingTotalMs <= 0) {
          throw new AgentTimeoutError(totalTimeoutMs);
        }
        if (remainingTotalMs < waitMs) {
          waitMs = remainingTotalMs;
          reportedTimeoutMs = totalTimeoutMs;
        }
      }

      const nextPromise = iterator.next();
      pendingNextPromise = nextPromise;

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AgentTimeoutError(reportedTimeoutMs)), waitMs);
      });

      const racers: Array<Promise<IteratorResult<T>>> = [nextPromise, timeoutPromise];
      if (signal) {
        racers.push(
          new Promise<never>((_, reject) => {
            if (signal.aborted) {
              reject(createAbortError(signal));
              return;
            }
            onAbort = () => reject(createAbortError(signal));
            signal.addEventListener("abort", onAbort, { once: true });
          }),
        );
      }

      const result = await Promise.race(racers);
      pendingNextPromise = undefined;
      clearWaiters();

      if (result.done) {
        finished = true;
        break;
      }

      yield result.value;
    }
  } finally {
    clearWaiters();

    if (!finished && iterator.return) {
      if (pendingNextPromise) {
        // Prevent an unhandled rejection if the abandoned next() rejects later.
        void pendingNextPromise.catch(() => {});
        // An async generator queues return() behind an unsettled next().
        // Fire-and-forget avoids deadlocking when the underlying stream is hung.
        void iterator.return().catch(() => {});
      } else {
        await iterator.return();
      }
    }
  }
}
