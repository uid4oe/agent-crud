import { describe, expect, it } from "vitest";
import {
  formatCalendarDate,
  formatDueDate,
  isValidIsoDate,
  parseLocalCalendarDate,
  toDateInputValue,
} from "./date";

describe("date helpers", () => {
  const ref = new Date(2026, 3, 15, 14, 30, 0); // April 15, 2026 (local)

  it("validates ISO calendar dates and rejects impossible calendar dates", () => {
    expect(isValidIsoDate("2026-04-15")).toBe(true);
    expect(isValidIsoDate("2026-04-15T10:30:00.000Z")).toBe(true);
    expect(isValidIsoDate("2026-04-15T00:00:00+00:00")).toBe(true);
    expect(isValidIsoDate("2026-04-15T00:00:00.000000Z")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true); // leap year
    expect(isValidIsoDate("2026-02-29")).toBe(false); // non-leap year
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("20265-05-01")).toBe(false);
    expect(isValidIsoDate("not-a-date")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
  });

  it("parses YYYY-MM-DD and UTC-midnight ISO variants in local calendar time without off-by-one", () => {
    const variants = [
      "2026-04-15",
      "2026-04-15T00:00Z",
      "2026-04-15T00:00:00Z",
      "2026-04-15T00:00:00.000Z",
      "2026-04-15T00:00:00.000000Z",
      "2026-04-15T00:00:00+00:00",
      "2026-04-15T00:00:00-00:00",
      "2026-04-15T00:00:00.000000+00:00",
    ];

    for (const variant of variants) {
      const parsed = parseLocalCalendarDate(variant);
      expect(parsed.getFullYear(), variant).toBe(2026);
      expect(parsed.getMonth(), variant).toBe(3);
      expect(parsed.getDate(), variant).toBe(15);
      expect(toDateInputValue(variant), variant).toBe("2026-04-15");
    }
  });

  it("returns empty output instead of Invalid Date for malformed or impossible date strings", () => {
    for (const bad of ["", "   ", "not-a-date", "2026-02-30", "2026-13-99"]) {
      expect(Number.isNaN(parseLocalCalendarDate(bad).getTime()), bad).toBe(true);
      expect(formatCalendarDate(bad), bad).toBe("");
      expect(formatDueDate(bad, ref), bad).toEqual({
        text: "",
        isOverdue: false,
        isSoon: false,
      });
      expect(toDateInputValue(bad), bad).toBe("");
    }
  });

  it("formats due today, tomorrow, overdue, soon, same-year future, and cross-year future dates accurately", () => {
    expect(formatDueDate("2026-04-15", ref)).toEqual({
      text: "Due today",
      isOverdue: false,
      isSoon: true,
    });

    expect(formatDueDate("2026-04-15T00:00:00+00:00", ref)).toEqual({
      text: "Due today",
      isOverdue: false,
      isSoon: true,
    });

    expect(formatDueDate("2026-04-15T00:00:00.000000Z", ref)).toEqual({
      text: "Due today",
      isOverdue: false,
      isSoon: true,
    });

    expect(formatDueDate("2026-04-16", ref)).toEqual({
      text: "Due tomorrow",
      isOverdue: false,
      isSoon: true,
    });

    expect(formatDueDate("2026-04-14", ref)).toEqual({
      text: "1d overdue",
      isOverdue: true,
      isSoon: false,
    });

    expect(formatDueDate("2026-04-10", ref)).toEqual({
      text: "5d overdue",
      isOverdue: true,
      isSoon: false,
    });

    expect(formatDueDate("2026-04-20", ref)).toEqual({
      text: "Due in 5d",
      isOverdue: false,
      isSoon: true,
    });

    const sameYearFuture = formatDueDate("2026-05-10", ref);
    expect(sameYearFuture.isOverdue).toBe(false);
    expect(sameYearFuture.isSoon).toBe(false);
    expect(sameYearFuture.text).toMatch(/May\s+10|10\s+May/);
    expect(sameYearFuture.text).not.toContain("2026");

    const nextYearFuture = formatDueDate("2027-05-10", ref);
    expect(nextYearFuture.isOverdue).toBe(false);
    expect(nextYearFuture.isSoon).toBe(false);
    expect(nextYearFuture.text).toMatch(/May\s+10|10\s+May/);
    expect(nextYearFuture.text).toContain("2027");
  });

  it("converts date strings cleanly for HTML date inputs", () => {
    expect(toDateInputValue("2026-04-15T00:00:00.000Z")).toBe("2026-04-15");
    expect(toDateInputValue("2026-04-15")).toBe("2026-04-15");
    expect(toDateInputValue(null)).toBe("");
    expect(toDateInputValue(undefined)).toBe("");
  });
});
