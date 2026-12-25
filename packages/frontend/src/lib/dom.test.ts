import { afterEach, describe, expect, it, vi } from "vitest";
import {
  escapeCssAttr,
  findScrollContainer,
  getScrollBehavior,
  isCoarsePointer,
  prefersReducedMotion,
} from "./dom";

describe("dom utilities", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalCss = globalThis.CSS;

  afterEach(() => {
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }

    if (originalDocument === undefined) {
      // @ts-expect-error restore undefined document in node test env
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }

    if (originalCss === undefined) {
      // @ts-expect-error restore undefined CSS in node test env
      delete globalThis.CSS;
    } else {
      globalThis.CSS = originalCss;
    }
  });

  describe("findScrollContainer", () => {
    it("returns null for null elements and prefers the closest selector match", () => {
      expect(findScrollContainer(null, '[data-chat-scroll="true"]')).toBeNull();

      const markedContainer = {} as HTMLElement;
      const anchor = {
        closest: vi.fn(() => markedContainer),
        parentElement: null,
      } as unknown as HTMLElement;

      expect(findScrollContainer(anchor, '[data-chat-scroll="true"]')).toBe(markedContainer);
      expect(anchor.closest).toHaveBeenCalledWith('[data-chat-scroll="true"]');
    });

    it("falls back to the first scrollable ancestor and stops before document.body", () => {
      const fakeHtml = { parentElement: null } as unknown as HTMLElement;
      const fakeBody = { parentElement: fakeHtml } as unknown as HTMLElement;
      const scrollParent = { parentElement: fakeBody } as unknown as HTMLElement;
      const plainParent = { parentElement: scrollParent } as unknown as HTMLElement;
      const anchor = {
        closest: () => null,
        parentElement: plainParent,
      } as unknown as HTMLElement;

      const getComputedStyle = vi.fn((el: HTMLElement) => {
        if (el === scrollParent) return { overflowY: "auto" } as CSSStyleDeclaration;
        if (el === fakeBody) return { overflowY: "scroll" } as CSSStyleDeclaration;
        return { overflowY: "visible" } as CSSStyleDeclaration;
      });

      // @ts-expect-error minimal document stub for node test env
      globalThis.document = { body: fakeBody, documentElement: fakeHtml };
      globalThis.window = { getComputedStyle } as unknown as Window & typeof globalThis;

      expect(findScrollContainer(anchor, '[data-panel-scroll="true"]')).toBe(scrollParent);

      // When no ancestor before body scrolls, returns null instead of document.body
      const nonScrollingParent = { parentElement: fakeBody } as unknown as HTMLElement;
      const orphanAnchor = {
        closest: () => null,
        parentElement: nonScrollingParent,
      } as unknown as HTMLElement;
      expect(findScrollContainer(orphanAnchor, '[data-panel-scroll="true"]')).toBeNull();
    });
  });

  describe("prefersReducedMotion & getScrollBehavior", () => {
    it("defaults safely when window or matchMedia is absent and respects reduced-motion queries", () => {
      // @ts-expect-error test SSR/node env without window
      delete globalThis.window;
      expect(prefersReducedMotion()).toBe(false);
      expect(getScrollBehavior()).toBe("smooth");
      expect(getScrollBehavior(true)).toBe("auto");

      globalThis.window = {
        matchMedia: vi.fn((query: string) => ({
          matches: query === "(prefers-reduced-motion: reduce)",
        })),
      } as unknown as Window & typeof globalThis;

      expect(prefersReducedMotion()).toBe(true);
      expect(getScrollBehavior()).toBe("auto");
    });
  });

  describe("isCoarsePointer", () => {
    it("defaults to false without window/matchMedia and detects coarse touch pointers", () => {
      // @ts-expect-error test SSR/node env without window
      delete globalThis.window;
      expect(isCoarsePointer()).toBe(false);

      globalThis.window = {} as unknown as Window & typeof globalThis;
      expect(isCoarsePointer()).toBe(false);

      globalThis.window = {
        matchMedia: vi.fn((query: string) => ({
          matches: query === "(pointer: coarse)",
        })),
      } as unknown as Window & typeof globalThis;
      expect(isCoarsePointer()).toBe(true);

      globalThis.window = {
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window & typeof globalThis;
      expect(isCoarsePointer()).toBe(false);
    });
  });

  describe("escapeCssAttr", () => {
    it("delegates to CSS.escape when present and falls back safely when absent", () => {
      const escapeMock = vi.fn((value: string) => `escaped:${value}`);
      globalThis.CSS = { escape: escapeMock } as unknown as typeof CSS;
      expect(escapeCssAttr('id"1')).toBe('escaped:id"1');
      expect(escapeMock).toHaveBeenCalledWith('id"1');

      // @ts-expect-error simulate environment without CSS.escape
      delete globalThis.CSS;
      expect(escapeCssAttr('abc"def\\ghi\njkl')).toBe('abc\\"def\\\\ghi\\a jkl');
    });
  });
});
