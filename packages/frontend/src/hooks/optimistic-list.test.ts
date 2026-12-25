import { describe, expect, it, vi } from "vitest";
import {
  createCrudMutationCallbacks,
  createOptimisticRowMutationOptions,
  InFlightCounter,
  type ListCacheHandle,
  type ListPage,
  patchListItem,
} from "./optimistic-list";

interface DemoItem {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed";
}

interface DemoPage extends ListPage<DemoItem> {
  total: number;
}

describe("optimistic-list helpers", () => {
  it("tracks concurrent mutations accurately with InFlightCounter", () => {
    const counter = new InFlightCounter();
    expect(counter.isIdle).toBe(true);

    counter.increment();
    expect(counter.isIdle).toBe(false);
    counter.increment();
    expect(counter.isIdle).toBe(false);

    expect(counter.decrement()).toBe(false);
    expect(counter.isIdle).toBe(false);
    expect(counter.decrement()).toBe(true);
    expect(counter.isIdle).toBe(true);

    // Extra decrement clamps cleanly at 0
    expect(counter.decrement()).toBe(true);
    expect(counter.isIdle).toBe(true);
  });

  it("patches a single item in a page without mutating siblings or page metadata", () => {
    const page: DemoPage = {
      total: 2,
      data: [
        { id: "1", title: "First", status: "pending" },
        { id: "2", title: "Second", status: "pending" },
      ],
    };

    const next = patchListItem(page, "2", (item) => ({ ...item, status: "completed" as const }));

    expect(next).not.toBe(page);
    expect(next.total).toBe(2);
    expect(next.data[0]).toBe(page.data[0]);
    expect(next.data[1]).toEqual({ id: "2", title: "Second", status: "completed" });
    expect(page.data[1].status).toBe("pending");
  });

  it("creates CRUD mutation callbacks that invalidate and toast on success/error", () => {
    const invalidate = vi.fn();
    const addToast = vi.fn();
    const callbacks = createCrudMutationCallbacks({
      invalidate,
      addToast,
      successMessage: "Task saved",
      errorAction: "Failed to save task",
    });

    callbacks.onSuccess();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith("Task saved", "success");

    callbacks.onError({ message: "Validation failed" });
    expect(addToast).toHaveBeenCalledWith("Failed to save task: Validation failed.", "error");

    callbacks.onError(null);
    expect(addToast).toHaveBeenCalledWith("Failed to save task. Please try again.", "error");
  });

  it("applies optimistic row moves, rolls back against captured query key on error, and fires onIdle only when all concurrent mutations settle", async () => {
    const pages = new Map<string, DemoPage>([
      [
        "filter-a",
        {
          total: 2,
          data: [
            { id: "t1", title: "Write docs", status: "pending" },
            { id: "t2", title: "Ship release", status: "in_progress" },
          ],
        },
      ],
    ]);

    let activeQueryKey = "filter-a";
    const cancel = vi.fn(async () => {});
    const cache: ListCacheHandle<string, DemoPage> = {
      cancel,
      getData: (key) => pages.get(key),
      setData: (key, data) => {
        pages.set(key, data);
      },
    };
    const counter = new InFlightCounter();
    const addToast = vi.fn();
    const onIdle = vi.fn();

    const options = createOptimisticRowMutationOptions<
      DemoPage,
      string,
      { id: string; status: DemoItem["status"] }
    >({
      getQueryArg: () => activeQueryKey,
      cache,
      counter,
      getPatchAndRollback: (prev, vars) =>
        prev.status === vars.status
          ? null
          : { patch: { status: vars.status }, rollback: { status: prev.status } },
      getErrorAction: () => "Failed to update task status",
      addToast,
      onIdle,
    });

    // Start two concurrent optimistic moves
    const ctx1 = await options.onMutate({ id: "t1", status: "in_progress" });
    const ctx2 = await options.onMutate({ id: "t2", status: "completed" });

    expect(cancel).toHaveBeenCalledTimes(2);
    expect(pages.get("filter-a")?.data.map((i) => i.status)).toEqual(["in_progress", "completed"]);

    // Even if active filter changes mid-flight, rollback targets the captured query arg
    activeQueryKey = "filter-b";
    options.onError({ message: "Network offline" }, { id: "t1", status: "in_progress" }, ctx1);
    expect(pages.get("filter-a")?.data[0].status).toBe("pending");
    expect(pages.get("filter-a")?.data[1].status).toBe("completed");
    expect(addToast).toHaveBeenCalledWith(
      "Failed to update task status: Network offline.",
      "error",
    );

    // First settle leaves 1 in-flight mutation, so onIdle must not fire yet
    options.onSettled();
    expect(onIdle).not.toHaveBeenCalled();

    // Second settle reaches 0 in-flight mutations and fires onIdle
    expect(ctx2.rollbackFields).toEqual({ status: "in_progress" });
    options.onSettled();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("skips cache writes cleanly when item is missing or transition returns null", async () => {
    const page: DemoPage = {
      total: 1,
      data: [{ id: "t1", title: "Already done", status: "completed" }],
    };
    const setData = vi.fn();
    const cache: ListCacheHandle<string, DemoPage> = {
      cancel: vi.fn(async () => {}),
      getData: () => page,
      setData,
    };
    const counter = new InFlightCounter();
    const addToast = vi.fn();
    const onIdle = vi.fn();

    const options = createOptimisticRowMutationOptions<
      DemoPage,
      string,
      { id: string; status: DemoItem["status"] }
    >({
      getQueryArg: () => "default",
      cache,
      counter,
      getPatchAndRollback: (prev, vars) =>
        prev.status === vars.status
          ? null
          : { patch: { status: vars.status }, rollback: { status: prev.status } },
      getErrorAction: () => "Failed to move task",
      addToast,
      onIdle,
    });

    const noOpCtx = await options.onMutate({ id: "t1", status: "completed" });
    expect(noOpCtx.rollbackFields).toBeNull();
    expect(setData).not.toHaveBeenCalled();

    const missingCtx = await options.onMutate({ id: "missing", status: "pending" });
    expect(missingCtx.rollbackFields).toBeNull();
    expect(setData).not.toHaveBeenCalled();

    options.onError(undefined, { id: "missing", status: "pending" }, missingCtx);
    expect(setData).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith("Failed to move task. Please try again.", "error");

    options.onSettled();
    expect(onIdle).not.toHaveBeenCalled();
    options.onSettled();
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
