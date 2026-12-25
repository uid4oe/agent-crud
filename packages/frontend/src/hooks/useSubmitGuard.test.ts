import { afterEach, describe, expect, it, vi } from "vitest";
import { SubmitGuardController } from "./useSubmitGuard";

describe("SubmitGuardController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("blocks duplicate async submissions until the promise settles (resolve or reject)", async () => {
    const guard = new SubmitGuardController();
    let resolveFirst!: () => void;
    const firstAction = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const secondAction = vi.fn();

    guard.run(firstAction);
    guard.run(secondAction);

    expect(firstAction).toHaveBeenCalledTimes(1);
    expect(secondAction).not.toHaveBeenCalled();
    expect(guard.isSubmitting).toBe(true);

    resolveFirst();
    await Promise.resolve();
    await Promise.resolve();
    expect(guard.isSubmitting).toBe(false);

    // Rejected promises also unlock cleanly without stalling future submits
    let rejectSecond!: (err: Error) => void;
    const rejectingAction = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSecond = reject;
        }),
    );
    guard.run(rejectingAction);
    expect(guard.isSubmitting).toBe(true);

    rejectSecond(new Error("save failed"));
    await Promise.resolve();
    await Promise.resolve();
    expect(guard.isSubmitting).toBe(false);

    guard.run(secondAction);
    expect(secondAction).toHaveBeenCalledTimes(1);
    guard.dispose();
  });

  it("guards same-tick sync double submits and keeps lock while isLoading stays true", () => {
    vi.useFakeTimers();
    const guard = new SubmitGuardController();
    const syncAction = vi.fn();

    guard.run(syncAction);
    guard.run(syncAction);
    expect(syncAction).toHaveBeenCalledTimes(1);
    expect(guard.isSubmitting).toBe(true);

    // If parent transitions isLoading=true before microtask/timer fires, guard stays locked
    guard.setLoading(true);
    vi.advanceTimersByTime(0);
    expect(guard.isSubmitting).toBe(true);

    guard.run(syncAction);
    expect(syncAction).toHaveBeenCalledTimes(1);

    // Unlock once loading completes
    guard.syncReset(true, false);
    expect(guard.isSubmitting).toBe(false);

    // When sync action does not flip isLoading, timer unlocks on next tick
    guard.run(syncAction);
    expect(syncAction).toHaveBeenCalledTimes(2);
    expect(guard.isSubmitting).toBe(true);

    vi.advanceTimersByTime(0);
    expect(guard.isSubmitting).toBe(false);
    guard.dispose();
  });

  it("unlocks immediately on close, synchronous throw, and dispose", () => {
    vi.useFakeTimers();
    const guard = new SubmitGuardController();

    expect(() =>
      guard.run(() => {
        throw new Error("sync boom");
      }),
    ).toThrow("sync boom");
    expect(guard.isSubmitting).toBe(false);

    guard.run(() => {});
    expect(guard.isSubmitting).toBe(true);

    guard.syncReset(false, true);
    expect(guard.isSubmitting).toBe(false);

    guard.syncReset(true, false);
    guard.run(() => {});
    expect(guard.isSubmitting).toBe(true);

    guard.dispose();
    expect(guard.isSubmitting).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
