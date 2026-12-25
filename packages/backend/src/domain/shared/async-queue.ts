export function createAbortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) {
    return reason;
  }
  const message =
    typeof reason === "string" && reason.length > 0 ? reason : "Operation was aborted";
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Lightweight per-key FIFO async lock.
 * Serializes operations sharing the same key while allowing distinct keys to run in parallel.
 */
export class KeyedAsyncQueue {
  private readonly tails = new Map<string, Promise<void>>();

  async acquire(key: string, signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const previous = this.tails.get(key) ?? Promise.resolve();
    let releaseSelf!: () => void;
    const selfDone = new Promise<void>((resolve) => {
      releaseSelf = resolve;
    });

    const nextTail = previous.then(() => selfDone);
    this.tails.set(key, nextTail);
    void nextTail.finally(() => {
      if (this.tails.get(key) === nextTail) {
        this.tails.delete(key);
      }
    });

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      releaseSelf();
    };

    if (!signal) {
      await previous;
      return release;
    }

    let onAbort: (() => void) | undefined;
    try {
      await Promise.race([
        previous,
        new Promise<never>((_, reject) => {
          if (signal.aborted) {
            reject(createAbortError(signal));
            return;
          }
          onAbort = () => reject(createAbortError(signal));
          signal.addEventListener("abort", onAbort, { once: true });
        }),
      ]);
      if (signal.aborted) {
        throw createAbortError(signal);
      }
      return release;
    } catch (error) {
      release();
      throw error;
    } finally {
      if (onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }
}
