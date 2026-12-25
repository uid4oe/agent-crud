import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import {
  MAX_URL_QUERY_LENGTH,
  MAX_URL_TAG_LENGTH,
  parseTasksUrlState,
  serializeTasksUrlState,
  type TasksUrlState,
} from "../lib/url-state";
import {
  type EmptyListFilterResetCheck,
  shouldResetEmptyListFilters,
  useResourceUrlState,
} from "./useResourceUrlState";

describe("shouldResetEmptyListFilters truth table", () => {
  const baseResettable: EmptyListFilterResetCheck = {
    isLoaded: true,
    loadedCount: 0,
    isFetching: false,
    isPlaceholderData: false,
    error: null,
    hasActiveFilter: true,
  };

  it("returns true only when loaded, idle, error-free, empty, and filtered", () => {
    expect(shouldResetEmptyListFilters(baseResettable)).toBe(true);
  });

  it("returns false whenever any single guard fails", () => {
    expect(shouldResetEmptyListFilters({ ...baseResettable, isLoaded: false })).toBe(false);
    expect(shouldResetEmptyListFilters({ ...baseResettable, loadedCount: 1 })).toBe(false);
    expect(shouldResetEmptyListFilters({ ...baseResettable, isFetching: true })).toBe(false);
    expect(shouldResetEmptyListFilters({ ...baseResettable, isPlaceholderData: true })).toBe(false);
    expect(shouldResetEmptyListFilters({ ...baseResettable, error: new Error("Failed") })).toBe(
      false,
    );
    expect(shouldResetEmptyListFilters({ ...baseResettable, hasActiveFilter: false })).toBe(false);
  });
});

describe("useResourceUrlState", () => {
  function renderHookInRouter(initialEntry: string) {
    let captured: { state: TasksUrlState; hadInvalidParams: boolean } | null = null;

    function Probe() {
      const result = useResourceUrlState({
        parse: parseTasksUrlState,
        serialize: serializeTasksUrlState,
      });
      captured = { state: result.state, hadInvalidParams: result.hadInvalidParams };
      return null;
    }

    renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: [initialEntry] }, createElement(Probe)),
    );

    if (!captured) {
      throw new Error("Expected Probe to capture hook result");
    }
    return captured as { state: TasksUrlState; hadInvalidParams: boolean };
  }

  it("parses clean task URL parameters without flagging invalid params", () => {
    const result = renderHookInRouter("/tasks?q=launch&priority=high&tag=ops&overdue=1&demo=true");

    expect(result.hadInvalidParams).toBe(false);
    expect(result.state).toEqual({
      q: "launch",
      priority: "high",
      tag: "ops",
      overdue: true,
      sort: undefined,
      order: "desc",
    });
  });

  it("flags oversized q/tag, whitespace-only q, control chars, and unknown params for replace cleanup", () => {
    const oversizedQ = "q".repeat(MAX_URL_QUERY_LENGTH + 20);
    const oversizedTag = "t".repeat(MAX_URL_TAG_LENGTH + 20);
    const oversized = renderHookInRouter(`/tasks?q=${oversizedQ}&tag=${oversizedTag}`);
    expect(oversized.hadInvalidParams).toBe(true);
    expect(oversized.state.q).toHaveLength(MAX_URL_QUERY_LENGTH);
    expect(oversized.state.tag).toHaveLength(MAX_URL_TAG_LENGTH);

    const wsOnly = renderHookInRouter("/tasks?q=%20%20");
    expect(wsOnly.hadInvalidParams).toBe(true);
    expect(wsOnly.state.q).toBe("");

    const withControl = renderHookInRouter("/tasks?q=hi%00there&tag=work%7F");
    expect(withControl.hadInvalidParams).toBe(true);
    expect(withControl.state.q).toBe("hithere");
    expect(withControl.state.tag).toBe("work");

    const unknown = renderHookInRouter("/tasks?demo=true&injected=1");
    expect(unknown.hadInvalidParams).toBe(true);
  });
});
