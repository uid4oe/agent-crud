import { describe, expect, it } from "vitest";
import { AgentTimeoutError, withTimeout } from "./agent-timeout.js";

async function* yieldValues<T>(values: T[], delayMs = 0): AsyncGenerator<T> {
  for (const value of values) {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    yield value;
  }
}

async function* hungGenerator(): AsyncGenerator<string> {
  yield "first";
  await new Promise<never>(() => {
    // intentionally never resolves
  });
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const items: T[] = [];
  for await (const item of gen) items.push(item);
  return items;
}

describe("AgentTimeoutError", () => {
  it("has correct name, message, and 503 httpStatus", () => {
    const err = new AgentTimeoutError(5000);
    expect(err.name).toBe("AgentTimeoutError");
    expect(err.message).toContain("5000ms");
    expect(err.httpStatus).toBe(503);
    expect(err).toBeInstanceOf(Error);
  });
});

describe("withTimeout", () => {
  it("yields all values when under timeout", async () => {
    const source = yieldValues([1, 2, 3]);
    const result = await collect(withTimeout(source, 5000));
    expect(result).toEqual([1, 2, 3]);
  });

  it("throws AgentTimeoutError when source is too slow", async () => {
    const source = yieldValues([1, 2], 200);

    await expect(async () => {
      await collect(withTimeout(source, 50));
    }).rejects.toThrow(AgentTimeoutError);
  });

  it("resolves timeout promptly on a truly hung generator without deadlocking", async () => {
    const start = Date.now();
    const collected: string[] = [];

    await expect(async () => {
      for await (const item of withTimeout(hungGenerator(), 40)) {
        collected.push(item);
      }
    }).rejects.toThrow(AgentTimeoutError);

    const elapsed = Date.now() - start;
    expect(collected).toEqual(["first"]);
    expect(elapsed).toBeLessThan(500);
  });

  it("enforces total call deadline even when yields stay within idle timeout", async () => {
    // Yields every 30ms (< 80ms idle timeout), but 10 items = 300ms (> 90ms total timeout)
    const source = yieldValues([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 30);

    await expect(async () => {
      await collect(withTimeout(source, 80, 90));
    }).rejects.toThrow(AgentTimeoutError);
  });

  it("handles empty source", async () => {
    const source = yieldValues([]);
    const result = await collect(withTimeout(source, 5000));
    expect(result).toEqual([]);
  });

  it("handles single-item source", async () => {
    const source = yieldValues(["hello"]);
    const result = await collect(withTimeout(source, 5000));
    expect(result).toEqual(["hello"]);
  });

  it("resets idle timeout between yields when no total deadline is exceeded", async () => {
    const source = yieldValues([1, 2, 3, 4, 5], 30);
    const result = await collect(withTimeout(source, 100));
    expect(result).toEqual([1, 2, 3, 4, 5]);
  });

  it("aborts a hung generator immediately when AbortSignal fires", async () => {
    const ac = new AbortController();
    const collected: string[] = [];
    const start = Date.now();

    setTimeout(() => ac.abort("client disconnected"), 25);

    await expect(async () => {
      for await (const item of withTimeout(hungGenerator(), 10_000, 30_000, ac.signal)) {
        collected.push(item);
      }
    }).rejects.toMatchObject({ name: "AbortError", message: "client disconnected" });

    expect(collected).toEqual(["first"]);
    expect(Date.now() - start).toBeLessThan(300);
  });

  it("throws immediately when AbortSignal is already aborted before iteration starts", async () => {
    const ac = new AbortController();
    ac.abort();

    await expect(
      collect(withTimeout(yieldValues(["never"]), 5000, 10000, ac.signal)),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
