import { describe, expect, it, vi } from "vitest";
import { fetchAllPages } from "./pagination.js";
import type { PaginatedResult, PaginationInput } from "./types.js";

describe("fetchAllPages", () => {
  it("returns an empty array when total is 0", async () => {
    const fetchPage = vi.fn(
      async (p: PaginationInput): Promise<PaginatedResult<string>> => ({
        data: [],
        total: 0,
        limit: p.limit ?? 500,
        offset: p.offset ?? 0,
      }),
    );

    const items = await fetchAllPages(fetchPage);

    expect(items).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith({ limit: 500, offset: 0 });
  });

  it("returns all items in one call when everything fits in a single page", async () => {
    const fetchPage = vi.fn(
      async (): Promise<PaginatedResult<number>> => ({
        data: [1, 2, 3],
        total: 3,
        limit: 500,
        offset: 0,
      }),
    );

    const items = await fetchAllPages(fetchPage);

    expect(items).toEqual([1, 2, 3]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("fetches across multiple pages advancing offset by returned data length", async () => {
    const fetchPage = vi
      .fn<(p: PaginationInput) => Promise<PaginatedResult<string>>>()
      .mockResolvedValueOnce({ data: ["a", "b"], total: 5, limit: 2, offset: 0 })
      .mockResolvedValueOnce({ data: ["c", "d"], total: 5, limit: 2, offset: 2 })
      .mockResolvedValueOnce({ data: ["e"], total: 5, limit: 2, offset: 4 });

    const items = await fetchAllPages(fetchPage, 2);

    expect(items).toEqual(["a", "b", "c", "d", "e"]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { limit: 2, offset: 0 });
    expect(fetchPage).toHaveBeenNthCalledWith(2, { limit: 2, offset: 2 });
    expect(fetchPage).toHaveBeenNthCalledWith(3, { limit: 2, offset: 4 });
  });

  it("guards against infinite loops when a page returns empty data before reaching total", async () => {
    const fetchPage = vi
      .fn<(p: PaginationInput) => Promise<PaginatedResult<string>>>()
      .mockResolvedValueOnce({ data: ["a", "b"], total: 100, limit: 2, offset: 0 })
      .mockResolvedValueOnce({ data: [], total: 100, limit: 2, offset: 2 });

    const items = await fetchAllPages(fetchPage, 2);

    expect(items).toEqual(["a", "b"]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("stops immediately when a page returns empty data on the first request with non-zero total", async () => {
    const fetchPage = vi.fn(
      async (): Promise<PaginatedResult<string>> => ({
        data: [],
        total: 10,
        limit: 50,
        offset: 0,
      }),
    );

    const items = await fetchAllPages(fetchPage, 50);

    expect(items).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("terminates when returned items exceed stale total count", async () => {
    const fetchPage = vi.fn(
      async (): Promise<PaginatedResult<number>> => ({
        data: [1, 2, 3, 4],
        total: 2,
        limit: 10,
        offset: 0,
      }),
    );

    const items = await fetchAllPages(fetchPage, 10);

    expect(items).toEqual([1, 2, 3, 4]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
