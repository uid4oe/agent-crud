import { describe, expect, it } from "vitest";
import { isValidIsoDateString, parseIsoDate } from "./date.js";
import { ValidationError } from "./errors/index.js";

describe("isValidIsoDateString", () => {
  it("accepts valid YYYY-MM-DD dates", () => {
    expect(isValidIsoDateString("2026-01-15")).toBe(true);
    expect(isValidIsoDateString("2026-12-31")).toBe(true);
  });

  it("accepts full ISO 8601 timestamps with Z, fractional seconds, and timezone offsets", () => {
    expect(isValidIsoDateString("2026-06-01T12:30:00Z")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T12:30Z")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T12:30:45.123Z")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T12:30:45.123456789+02:00")).toBe(true);
    expect(isValidIsoDateString("2026-06-01T08:00:00-05:00")).toBe(true);
  });

  it("trims surrounding whitespace before validating", () => {
    expect(isValidIsoDateString("  2026-06-01  ")).toBe(true);
    expect(isValidIsoDateString("\n2026-06-01T00:00:00Z\t")).toBe(true);
  });

  it("handles leap years accurately", () => {
    expect(isValidIsoDateString("2024-02-29")).toBe(true);
    expect(isValidIsoDateString("2000-02-29")).toBe(true);
    expect(isValidIsoDateString("2026-02-29")).toBe(false);
    expect(isValidIsoDateString("1900-02-29")).toBe(false);
  });

  it("rejects impossible calendar dates", () => {
    expect(isValidIsoDateString("2026-02-30")).toBe(false);
    expect(isValidIsoDateString("2026-04-31")).toBe(false);
    expect(isValidIsoDateString("2026-13-01")).toBe(false);
    expect(isValidIsoDateString("2026-00-10")).toBe(false);
    expect(isValidIsoDateString("2026-01-00")).toBe(false);
  });

  it("rejects non-ISO strings and timestamps missing timezone designators", () => {
    expect(isValidIsoDateString("")).toBe(false);
    expect(isValidIsoDateString("   ")).toBe(false);
    expect(isValidIsoDateString("not-a-date")).toBe(false);
    expect(isValidIsoDateString("06/01/2026")).toBe(false);
    expect(isValidIsoDateString("2026-06-01T12:00:00")).toBe(false);
  });
});

describe("parseIsoDate", () => {
  it("parses trimmed valid ISO dates into Date instances", () => {
    const dateOnly = parseIsoDate("  2026-06-01  ", "dueDate");
    expect(dateOnly).toBeInstanceOf(Date);
    expect(dateOnly.toISOString()).toBe("2026-06-01T00:00:00.000Z");

    const timestamp = parseIsoDate("2026-06-01T14:30:00Z", "targetDate");
    expect(timestamp.toISOString()).toBe("2026-06-01T14:30:00.000Z");
  });

  it("throws ValidationError with field metadata for invalid dates", () => {
    expect(() => parseIsoDate("2026-02-30", "dueDate")).toThrow(ValidationError);

    try {
      parseIsoDate("bad-date", "targetDate");
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const err = error as ValidationError;
      expect(err.message).toContain("targetDate");
      expect(err.details).toEqual({ field: "targetDate", value: "bad-date" });
    }
  });
});
