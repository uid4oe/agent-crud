import { describe, expect, it } from "vitest";
import {
  defaultSortOrderForField,
  MAX_URL_QUERY_LENGTH,
  MAX_URL_TAG_LENGTH,
  parseGoalsUrlState,
  parseNotesUrlState,
  parseTasksUrlState,
  serializeGoalsUrlState,
  serializeNotesUrlState,
  serializeTasksUrlState,
  withPreservedDemoParam,
} from "./url-state";

describe("url-state helpers", () => {
  it("picks smart default sort directions per field", () => {
    expect(defaultSortOrderForField("title")).toBe("asc");
    expect(defaultSortOrderForField("dueDate")).toBe("asc");
    expect(defaultSortOrderForField("targetDate")).toBe("asc");
    expect(defaultSortOrderForField("updatedAt")).toBe("desc");
    expect(defaultSortOrderForField("createdAt")).toBe("desc");
    expect(defaultSortOrderForField("priority")).toBe("desc");
    expect(defaultSortOrderForField(undefined)).toBe("desc");
  });

  it("round-trips valid task URL state and preserves demo=true", () => {
    const initial = new URLSearchParams("demo=true");
    const serialized = serializeTasksUrlState(
      {
        q: "launch",
        priority: "high",
        tag: "work",
        overdue: true,
        sort: "dueDate",
        order: "asc",
      },
      initial,
    );

    expect(serialized.get("demo")).toBe("true");
    expect(serialized.get("q")).toBe("launch");
    expect(serialized.get("priority")).toBe("high");
    expect(serialized.get("tag")).toBe("work");
    expect(serialized.get("overdue")).toBe("1");
    expect(serialized.get("sort")).toBe("dueDate");
    expect(serialized.get("order")).toBe("asc");

    const parsed = parseTasksUrlState(serialized);
    expect(parsed.hadInvalidParams).toBe(false);
    expect(parsed.state).toEqual({
      q: "launch",
      priority: "high",
      tag: "work",
      overdue: true,
      sort: "dueDate",
      order: "asc",
    });
  });

  it("sanitizes malformed task enums, invalid sort/order, and non-1 overdue values without throwing", () => {
    const parsed = parseTasksUrlState(
      "?priority=bogus&sort=hacked&order=sideways&overdue=maybe&tag=%20%20&demo=true",
    );
    expect(parsed.hadInvalidParams).toBe(true);
    expect(parsed.state).toEqual({
      q: "",
      priority: undefined,
      tag: undefined,
      overdue: false,
      sort: undefined,
      order: "desc",
    });

    const clean = serializeTasksUrlState(parsed.state, "?demo=true&priority=bogus");
    expect(clean.toString()).toBe("demo=true");
  });

  it("applies smart default sort order when sort is valid but order is omitted or malformed", () => {
    const omittedOrder = parseTasksUrlState("?sort=title");
    expect(omittedOrder.hadInvalidParams).toBe(false);
    expect(omittedOrder.state.sort).toBe("title");
    expect(omittedOrder.state.order).toBe("asc");

    const invalidOrder = parseGoalsUrlState("?sort=targetDate&order=sideways");
    expect(invalidOrder.hadInvalidParams).toBe(true);
    expect(invalidOrder.state.sort).toBe("targetDate");
    expect(invalidOrder.state.order).toBe("asc");

    const orphanOrder = parseNotesUrlState("?order=asc");
    expect(orphanOrder.hadInvalidParams).toBe(true);
    expect(orphanOrder.state.sort).toBeUndefined();
    expect(orphanOrder.state.order).toBe("desc");
  });

  it("round-trips and sanitizes note URL state", () => {
    const serialized = serializeNotesUrlState(
      {
        q: "api",
        category: "reference",
        tag: "docs",
        sort: "title",
        order: "asc",
      },
      "?demo=true",
    );
    expect(serialized.get("demo")).toBe("true");
    const parsed = parseNotesUrlState(serialized);
    expect(parsed.hadInvalidParams).toBe(false);
    expect(parsed.state).toEqual({
      q: "api",
      category: "reference",
      tag: "docs",
      sort: "title",
      order: "asc",
    });

    const bogus = parseNotesUrlState("?category=secret&sort=priority&order=up");
    expect(bogus.hadInvalidParams).toBe(true);
    expect(bogus.state).toEqual({
      q: "",
      category: undefined,
      tag: undefined,
      sort: undefined,
      order: "desc",
    });
  });

  it("round-trips and sanitizes goal URL state", () => {
    const serialized = serializeGoalsUrlState(
      {
        q: "marathon",
        category: "fitness",
        sort: "targetDate",
        order: "asc",
      },
      "?demo=true",
    );
    expect(serialized.get("demo")).toBe("true");
    const parsed = parseGoalsUrlState(serialized);
    expect(parsed.hadInvalidParams).toBe(false);
    expect(parsed.state).toEqual({
      q: "marathon",
      category: "fitness",
      sort: "targetDate",
      order: "asc",
    });

    const bogus = parseGoalsUrlState("?category=career&sort=dueDate");
    expect(bogus.hadInvalidParams).toBe(true);
    expect(bogus.state).toEqual({
      q: "",
      category: undefined,
      sort: undefined,
      order: "desc",
    });
  });

  it("strips control characters, rejects whitespace-only q, caps q/tag lengths, and flags unknown params", () => {
    // Whitespace-only q is rejected
    const wsOnly = parseTasksUrlState("?q=%20%20%20");
    expect(wsOnly.hadInvalidParams).toBe(true);
    expect(wsOnly.state.q).toBe("");

    // Control characters stripped from q and tag
    const withControlChars = parseNotesUrlState(
      new URLSearchParams({ q: "hello\u0000\u001fworld\u007f", tag: "docs\u0007\u007f" }),
    );
    expect(withControlChars.hadInvalidParams).toBe(true);
    expect(withControlChars.state.q).toBe("helloworld");
    expect(withControlChars.state.tag).toBe("docs");

    // Control-char-only q and tag collapse to empty / undefined
    const controlOnly = parseTasksUrlState(
      new URLSearchParams({ q: "\u0000\u001b", tag: "\u0007\u007f" }),
    );
    expect(controlOnly.hadInvalidParams).toBe(true);
    expect(controlOnly.state.q).toBe("");
    expect(controlOnly.state.tag).toBeUndefined();

    // Oversized q (>500) and tag (>100) are clamped and flagged invalid
    const oversizedQ = "a".repeat(MAX_URL_QUERY_LENGTH + 75);
    const oversizedTag = "t".repeat(MAX_URL_TAG_LENGTH + 40);
    const clamped = parseTasksUrlState(
      new URLSearchParams({ q: oversizedQ, tag: oversizedTag, demo: "true" }),
    );
    expect(clamped.hadInvalidParams).toBe(true);
    expect(clamped.state.q).toHaveLength(MAX_URL_QUERY_LENGTH);
    expect(clamped.state.tag).toHaveLength(MAX_URL_TAG_LENGTH);

    // Unknown query parameters are flagged across routes, while demo is recognized
    expect(parseTasksUrlState("?demo=true").hadInvalidParams).toBe(false);
    expect(parseTasksUrlState("?foo=bar&demo=true").hadInvalidParams).toBe(true);
    expect(parseTasksUrlState("?category=meeting").hadInvalidParams).toBe(true);
    expect(parseNotesUrlState("?priority=high").hadInvalidParams).toBe(true);
    expect(parseGoalsUrlState("?tag=fitness").hadInvalidParams).toBe(true);

    // Serializers drop unknown params while preserving sanitized values and demo=true
    const cleaned = serializeTasksUrlState(clamped.state, "?foo=bar&demo=true");
    expect(cleaned.get("foo")).toBeNull();
    expect(cleaned.get("demo")).toBe("true");
    expect(cleaned.get("q")).toHaveLength(MAX_URL_QUERY_LENGTH);
    expect(cleaned.get("tag")).toHaveLength(MAX_URL_TAG_LENGTH);
  });

  it("preserves demo=true across navigation paths, existing queries, and hashes", () => {
    expect(withPreservedDemoParam("/chat", "?demo=true")).toBe("/chat?demo=true");
    expect(withPreservedDemoParam("/tasks", "?foo=1&demo=true")).toBe("/tasks?demo=true");
    expect(withPreservedDemoParam("/tasks?priority=high", "?demo=true")).toBe(
      "/tasks?priority=high&demo=true",
    );
    expect(withPreservedDemoParam("/chat#main", "?demo=true")).toBe("/chat?demo=true#main");
    expect(withPreservedDemoParam("/tasks", "")).toBe("/tasks");
    expect(withPreservedDemoParam("/tasks", "?demo=false")).toBe("/tasks");
  });
});
