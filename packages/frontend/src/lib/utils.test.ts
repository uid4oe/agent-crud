import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cn,
  copyTextToClipboard,
  createUuid,
  formatActionError,
  parseTags,
  timeAgo,
} from "./utils";

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("utils", () => {
  describe("cn", () => {
    it("merges conditional classes and resolves conflicting Tailwind utilities", () => {
      const isActive = true;
      const isDisabled = false;
      expect(cn("px-2 py-1", isActive && "bg-blue-500", isDisabled && "opacity-50")).toBe(
        "px-2 py-1 bg-blue-500",
      );
      expect(cn("p-2 text-sm", "p-4")).toBe("text-sm p-4");
      expect(cn(undefined, null, "", ["flex", "gap-2"])).toBe("flex gap-2");
    });
  });

  describe("createUuid", () => {
    const originalCrypto = globalThis.crypto;

    afterEach(() => {
      Object.defineProperty(globalThis, "crypto", {
        value: originalCrypto,
        configurable: true,
        writable: true,
      });
    });

    it("uses crypto.randomUUID when available", () => {
      const id = createUuid();
      expect(id).toMatch(UUID_V4_PATTERN);
    });

    it("falls back to RFC 4122 v4 via crypto.getRandomValues when randomUUID is absent", () => {
      const getRandomValues = vi.fn((arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) {
          arr[i] = (i * 17 + 5) & 0xff;
        }
        return arr;
      });
      Object.defineProperty(globalThis, "crypto", {
        value: { getRandomValues },
        configurable: true,
        writable: true,
      });

      const id = createUuid();
      expect(getRandomValues).toHaveBeenCalledTimes(1);
      expect(id).toMatch(UUID_V4_PATTERN);
    });

    it("falls back safely to Math.random when crypto is completely absent", () => {
      Object.defineProperty(globalThis, "crypto", {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const id = createUuid();
      expect(id).toMatch(UUID_V4_PATTERN);
    });
  });

  describe("copyTextToClipboard", () => {
    const originalNavigator = globalThis.navigator;
    const originalDocument = globalThis.document;

    afterEach(() => {
      Object.defineProperty(globalThis, "navigator", {
        value: originalNavigator,
        configurable: true,
        writable: true,
      });
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    });

    it("uses navigator.clipboard.writeText when available", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(globalThis, "navigator", {
        value: { clipboard: { writeText } },
        configurable: true,
        writable: true,
      });

      await expect(copyTextToClipboard("hello world")).resolves.toBe(true);
      expect(writeText).toHaveBeenCalledWith("hello world");
    });

    it("falls back to off-screen textarea and document.execCommand when clipboard API fails or is absent", async () => {
      const writeText = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
      Object.defineProperty(globalThis, "navigator", {
        value: { clipboard: { writeText } },
        configurable: true,
        writable: true,
      });

      const prevFocus = vi.fn();
      const select = vi.fn();
      const setSelectionRange = vi.fn();
      const remove = vi.fn();
      const appendChild = vi.fn();
      const fakeTextarea = {
        value: "",
        style: {} as Record<string, string>,
        setAttribute: vi.fn(),
        select,
        setSelectionRange,
        remove,
      };
      const execCommand = vi.fn().mockReturnValue(true);

      globalThis.document = {
        activeElement: { focus: prevFocus },
        body: { appendChild },
        createElement: vi.fn(() => fakeTextarea),
        execCommand,
      } as unknown as Document;

      await expect(copyTextToClipboard("fallback text")).resolves.toBe(true);
      expect(fakeTextarea.value).toBe("fallback text");
      expect(appendChild).toHaveBeenCalledWith(fakeTextarea);
      expect(select).toHaveBeenCalledTimes(1);
      expect(setSelectionRange).toHaveBeenCalledWith(0, "fallback text".length);
      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(remove).toHaveBeenCalledTimes(1);
      expect(prevFocus).toHaveBeenCalledTimes(1);
    });

    it("returns false cleanly without throwing when no clipboard mechanism is available", async () => {
      Object.defineProperty(globalThis, "navigator", {
        value: {},
        configurable: true,
        writable: true,
      });
      // @ts-expect-error clear document in node test env
      delete globalThis.document;

      await expect(copyTextToClipboard("cannot copy")).resolves.toBe(false);
    });
  });

  describe("timeAgo", () => {
    const fixedNow = new Date("2026-04-15T12:00:00.000Z");

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(fixedNow);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("formats relative durations from seconds to days and falls back to locale date after 30 days", () => {
      expect(timeAgo("2026-04-15T11:59:30.000Z")).toBe("just now");
      expect(timeAgo("2026-04-15T11:55:00.000Z")).toBe("5m ago");
      expect(timeAgo("2026-04-15T09:00:00.000Z")).toBe("3h ago");
      expect(timeAgo("2026-04-10T12:00:00.000Z")).toBe("5d ago");

      const oldDate = "2026-02-01T12:00:00.000Z";
      expect(timeAgo(oldDate)).toBe(new Date(oldDate).toLocaleDateString());
    });

    it("returns an empty string for invalid or empty dates instead of Invalid Date", () => {
      expect(timeAgo("not-a-date")).toBe("");
      expect(timeAgo("")).toBe("");
      expect(timeAgo("2026-99-99")).toBe("");
    });
  });

  describe("parseTags", () => {
    it("splits, trims, strips leading hashes, drops blanks, and deduplicates case-insensitively", () => {
      expect(parseTags(" work, Design, WORK,  , api ")).toEqual(["work", "Design", "api"]);
      expect(parseTags("#work, ##urgent, #Work, ###, # api")).toEqual(["work", "urgent", "api"]);
      expect(parseTags("   ")).toEqual([]);
    });
  });

  describe("formatActionError", () => {
    it("surfaces concise actionable errors while masking opaque or verbose failures", () => {
      expect(formatActionError({ message: "Invalid due date." }, "Failed to update task")).toBe(
        "Failed to update task: Invalid due date.",
      );
      expect(formatActionError({ message: "Failed to fetch" }, "Failed to delete note")).toBe(
        "Failed to delete note. Please try again.",
      );
      expect(formatActionError({ message: '[{"code":"too_small"}]' }, "Failed to save")).toBe(
        "Failed to save. Please try again.",
      );
      expect(formatActionError(undefined, "Failed to save")).toBe(
        "Failed to save. Please try again.",
      );
    });
  });
});
