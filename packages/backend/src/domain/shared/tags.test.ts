import { describe, expect, it } from "vitest";
import { normalizeTags } from "./tags.js";

describe("normalizeTags", () => {
  it("trims whitespace and drops empty entries", () => {
    expect(normalizeTags(["  work ", "", "   ", "\tpersonal\n"])).toEqual(["work", "personal"]);
  });

  it("deduplicates tags case-insensitively while preserving first-seen casing", () => {
    expect(normalizeTags(["Work", "work", "WORK", "Urgent", " urgent ", "API", "api"])).toEqual([
      "Work",
      "Urgent",
      "API",
    ]);
  });

  it("returns an empty array for empty or blank-only input", () => {
    expect(normalizeTags([])).toEqual([]);
    expect(normalizeTags(["", "   "])).toEqual([]);
  });
});
