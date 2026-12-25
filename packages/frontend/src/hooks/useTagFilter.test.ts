import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  computeToggledTag,
  extractAvailableTags,
  resolveCanonicalTag,
  useTagFilter,
} from "./useTagFilter";

describe("useTagFilter helpers", () => {
  it("extracts case-insensitively deduplicated, sorted tags from items", () => {
    expect(extractAvailableTags(undefined)).toEqual([]);
    expect(extractAvailableTags([])).toEqual([]);
    expect(
      extractAvailableTags([
        { tags: ["Design", "api", "Backend"] },
        { tags: ["API", "design", "ops"] },
        { tags: undefined },
      ]),
    ).toEqual(["api", "Backend", "Design", "ops"]);
  });

  it("resolves canonical tag casing from availableTags and falls back gracefully", () => {
    const available = ["API", "Design", "Work"];

    expect(resolveCanonicalTag(available, undefined)).toBeUndefined();
    expect(resolveCanonicalTag(available, "api")).toBe("API");
    expect(resolveCanonicalTag(available, "DESIGN")).toBe("Design");
    expect(resolveCanonicalTag(available, "unknown")).toBe("unknown");
  });

  it("toggles tags cleanly by canonicalizing selections and clearing active tags case-insensitively", () => {
    const available = ["API", "Design", "Work"];

    // Selecting an unselected tag uses canonical casing
    expect(computeToggledTag(available, undefined, "api")).toBe("API");
    // Clicking the currently active tag (same or different case) clears selection
    expect(computeToggledTag(available, "API", "API")).toBeUndefined();
    expect(computeToggledTag(available, "api", "API")).toBeUndefined();
    expect(computeToggledTag(available, "API", "api")).toBeUndefined();
    // Clicking a different tag switches selection to canonical casing
    expect(computeToggledTag(available, "API", "design")).toBe("Design");
    // Clicking a tag outside availableTags selects the clicked value
    expect(computeToggledTag(available, undefined, "custom")).toBe("custom");
  });

  it("wires availableTags, canonicalSelectedTag, and handleToggleTag through useTagFilter", () => {
    const onTagChange = vi.fn();
    let captured: ReturnType<typeof useTagFilter<{ tags: string[] }>> | null = null;

    function Probe() {
      captured = useTagFilter({
        items: [{ tags: ["Backend", "api"] }, { tags: ["API", "Frontend"] }],
        selectedTag: "backend",
        isFetching: false,
        isPlaceholderData: false,
        error: null,
        onTagChange,
      });
      return null;
    }

    renderToStaticMarkup(createElement(Probe));

    expect(captured).not.toBeNull();
    expect(captured!.availableTags).toEqual(["api", "Backend", "Frontend"]);
    expect(captured!.canonicalSelectedTag).toBe("Backend");

    captured!.handleToggleTag("BACKEND");
    expect(onTagChange).toHaveBeenLastCalledWith(undefined);

    captured!.handleToggleTag("API");
    expect(onTagChange).toHaveBeenLastCalledWith("api");
  });
});
