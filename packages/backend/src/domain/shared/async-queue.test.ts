import { describe, expect, it } from "vitest";
import { createAbortError, isAbortError, KeyedAsyncQueue } from "./async-queue.js";

describe("KeyedAsyncQueue", () => {
  it("serializes concurrent operations on the same key in FIFO order", async () => {
    const queue = new KeyedAsyncQueue();
    const events: string[] = [];

    const first = (async () => {
      const release = await queue.acquire("conv-1");
      events.push("start-1");
      await new Promise((r) => setTimeout(r, 30));
      events.push("end-1");
      release();
    })();

    const second = (async () => {
      const release = await queue.acquire("conv-1");
      events.push("start-2");
      await new Promise((r) => setTimeout(r, 10));
      events.push("end-2");
      release();
    })();

    await Promise.all([first, second]);
    expect(events).toEqual(["start-1", "end-1", "start-2", "end-2"]);
  });

  it("allows operations on different keys to run concurrently", async () => {
    const queue = new KeyedAsyncQueue();
    const events: string[] = [];

    let releaseFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      void (async () => {
        const release = await queue.acquire("conv-a");
        releaseFirst = release;
        events.push("start-a");
        resolve();
      })();
    });

    await firstEntered;

    const releaseSecond = await queue.acquire("conv-b");
    events.push("start-b");
    releaseSecond();
    releaseFirst();

    expect(events).toEqual(["start-a", "start-b"]);
  });

  it("aborts a queued waiter immediately without letting a third waiter overlap the active holder", async () => {
    const queue = new KeyedAsyncQueue();
    const events: string[] = [];

    const release1 = await queue.acquire("conv-1");
    events.push("start-1");

    const ac2 = new AbortController();
    const waiter2 = queue.acquire("conv-1", ac2.signal);

    ac2.abort("client disconnected");
    await expect(waiter2).rejects.toThrow("client disconnected");

    // A third waiter arriving while holder 1 is still active must still wait for holder 1.
    let started3 = false;
    const waiter3 = (async () => {
      const release3 = await queue.acquire("conv-1");
      started3 = true;
      events.push("start-3");
      release3();
    })();

    await new Promise((r) => setTimeout(r, 20));
    expect(started3).toBe(false);

    events.push("end-1");
    release1();
    await waiter3;

    expect(events).toEqual(["start-1", "end-1", "start-3"]);
  });

  it("rejects immediately when signal is already aborted", async () => {
    const queue = new KeyedAsyncQueue();
    const ac = new AbortController();
    ac.abort();

    await expect(queue.acquire("conv-1", ac.signal)).rejects.toSatisfy((err: unknown) =>
      isAbortError(err),
    );
  });

  it("createAbortError preserves Error reasons and wraps non-Error reasons as AbortError", () => {
    const ac = new AbortController();
    const custom = new Error("custom abort");
    ac.abort(custom);
    expect(createAbortError(ac.signal)).toBe(custom);

    const ac2 = new AbortController();
    ac2.abort("cancelled");
    const wrapped = createAbortError(ac2.signal);
    expect(wrapped.name).toBe("AbortError");
    expect(wrapped.message).toBe("cancelled");
    expect(isAbortError(wrapped)).toBe(true);
  });
});
