import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyFeedbackController } from "./useCopyFeedback";

describe("CopyFeedbackController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("transitions idle -> copied -> idle after timeoutMs", async () => {
    vi.useFakeTimers();
    const copyFn = vi.fn(async () => true);
    const controller = new CopyFeedbackController({ timeoutMs: 1800, copyFn });
    const listener = vi.fn();
    const unsub = controller.subscribe(listener);

    expect(controller.getSnapshot()).toBe("idle");

    const ok = await controller.copy("hello");
    expect(ok).toBe(true);
    expect(copyFn).toHaveBeenCalledWith("hello");
    expect(controller.getSnapshot()).toBe("copied");
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1799);
    expect(controller.getSnapshot()).toBe("copied");

    vi.advanceTimersByTime(1);
    expect(controller.getSnapshot()).toBe("idle");
    expect(listener).toHaveBeenCalledTimes(2);

    unsub();
    controller.dispose();
  });

  it("reports failed state, invokes onError, and resets cleanly", async () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    const controller = new CopyFeedbackController({
      timeoutMs: 2000,
      copyFn: async () => false,
      onError,
    });

    const ok = await controller.copy("secret");
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toBe("failed");

    controller.reset();
    expect(controller.getSnapshot()).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);

    controller.dispose();
  });

  it("ignores stale copy resolutions after reset or dispose without leaking timers", async () => {
    vi.useFakeTimers();
    let resolveCopy!: (value: boolean) => void;
    const controller = new CopyFeedbackController({
      timeoutMs: 2000,
      copyFn: () =>
        new Promise<boolean>((resolve) => {
          resolveCopy = resolve;
        }),
    });

    const pendingAfterReset = controller.copy("first");
    controller.reset();
    resolveCopy(true);
    await pendingAfterReset;
    expect(controller.getSnapshot()).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);

    const pendingAfterDispose = controller.copy("second");
    controller.dispose();
    resolveCopy(true);
    await pendingAfterDispose;
    expect(controller.getSnapshot()).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restores copy feedback and error callbacks after dispose -> activate (StrictMode remount)", async () => {
    vi.useFakeTimers();
    let resolveStale!: (value: boolean) => void;
    let callCount = 0;
    const onError = vi.fn();
    const controller = new CopyFeedbackController({
      timeoutMs: 1800,
      onError,
      copyFn: () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<boolean>((resolve) => {
            resolveStale = resolve;
          });
        }
        return Promise.resolve(callCount === 2);
      },
    });

    const stale = controller.copy("before-cleanup");
    controller.dispose();
    controller.activate();

    resolveStale(true);
    await stale;
    expect(controller.getSnapshot()).toBe("idle");

    await controller.copy("after-remount");
    expect(controller.getSnapshot()).toBe("copied");

    vi.advanceTimersByTime(1800);
    expect(controller.getSnapshot()).toBe("idle");

    await controller.copy("failed-after-remount");
    expect(controller.getSnapshot()).toBe("failed");
    expect(onError).toHaveBeenCalledTimes(1);

    controller.dispose();
  });
});
