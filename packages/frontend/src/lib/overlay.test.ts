import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acquireBodyScrollLock,
  getOverlayDebugState,
  getVisibleFocusables,
  hasOpenModalOverlay,
  isBlockedByModalOverlay,
  isTopModalOverlay,
  popModalOverlay,
  pushModalOverlay,
  restoreOverlayFocus,
} from "./overlay";

describe("overlay modal stack and scroll lock", () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalDocument === undefined) {
      // @ts-expect-error restore undefined document in node test env
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }

    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("tracks stacked overlays in LIFO order so only the topmost overlay handles Escape", () => {
    expect(hasOpenModalOverlay()).toBe(false);

    const drawerId = pushModalOverlay();
    expect(hasOpenModalOverlay()).toBe(true);
    expect(isTopModalOverlay(drawerId)).toBe(true);

    const dialogId = pushModalOverlay();
    expect(isTopModalOverlay(drawerId)).toBe(false);
    expect(isTopModalOverlay(dialogId)).toBe(true);

    popModalOverlay(dialogId);
    expect(isTopModalOverlay(drawerId)).toBe(true);
    expect(hasOpenModalOverlay()).toBe(true);

    popModalOverlay(drawerId);
    expect(hasOpenModalOverlay()).toBe(false);
    expect(getOverlayDebugState().stackDepth).toBe(0);
  });

  it("reference-counts body scroll lock across stacked overlays and restores original overflow", () => {
    const fakeBody = { style: { overflow: "auto" } };
    // @ts-expect-error minimal document stub for node test env
    globalThis.document = { body: fakeBody, querySelector: () => null };

    const releaseOuter = acquireBodyScrollLock();
    expect(fakeBody.style.overflow).toBe("hidden");
    expect(getOverlayDebugState().scrollLockCount).toBe(1);

    const releaseInner = acquireBodyScrollLock();
    expect(fakeBody.style.overflow).toBe("hidden");
    expect(getOverlayDebugState().scrollLockCount).toBe(2);

    // Closing inner dialog must keep scroll locked for outer drawer
    releaseInner();
    expect(fakeBody.style.overflow).toBe("hidden");
    expect(getOverlayDebugState().scrollLockCount).toBe(1);

    // Double-release is idempotent
    releaseInner();
    expect(getOverlayDebugState().scrollLockCount).toBe(1);

    // Closing outer drawer restores saved overflow
    releaseOuter();
    expect(fakeBody.style.overflow).toBe("auto");
    expect(getOverlayDebugState().scrollLockCount).toBe(0);
  });

  it("falls back to focusing the new top stacked overlay container when previous focus disconnects", () => {
    const outerFocus = vi.fn();
    const innerFocus = vi.fn();
    const outerEl = { focus: outerFocus, isConnected: true } as unknown as HTMLElement;
    const innerEl = { focus: innerFocus, isConnected: true } as unknown as HTMLElement;

    const outerId = pushModalOverlay({ current: outerEl });
    const innerId = pushModalOverlay({ current: innerEl });

    // Closing inner overlay when its trigger element was deleted/disconnected
    const deletedButton = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;
    popModalOverlay(innerId);
    restoreOverlayFocus(deletedButton);

    expect(deletedButton.focus).not.toHaveBeenCalled();
    expect(outerFocus).toHaveBeenCalledTimes(1);

    // Null previous focus also falls back to the top overlay container
    restoreOverlayFocus(null);
    expect(outerFocus).toHaveBeenCalledTimes(2);

    // Connected previous focus still takes precedence over fallback container
    const connectedButton = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
    restoreOverlayFocus(connectedButton);
    expect(connectedButton.focus).toHaveBeenCalledTimes(1);
    expect(outerFocus).toHaveBeenCalledTimes(2);

    popModalOverlay(outerId);
    expect(getOverlayDebugState().stackDepth).toBe(0);
  });

  it("transfers outer previousFocus upward when outer and inner overlays close in the same commit", () => {
    const menuBtnFocus = vi.fn();
    const menuButton = { focus: menuBtnFocus, isConnected: true } as unknown as HTMLElement;
    const drawerResetBtn = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;
    const drawerEl = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;
    const dialogEl = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;

    const drawerId = pushModalOverlay({ current: drawerEl }, menuButton);
    const dialogId = pushModalOverlay({ current: dialogEl }, drawerResetBtn);

    // Parent effect cleanup runs first (outer drawer is not top, transfers menuButton to inner dialog)
    const outerPop = popModalOverlay(drawerId);
    expect(outerPop.wasTop).toBe(false);

    // Child effect cleanup runs second (inner dialog is top, stack empties, inherits menuButton)
    const innerPop = popModalOverlay(dialogId);
    expect(innerPop.wasTop).toBe(true);
    restoreOverlayFocus(innerPop.previousFocus, innerPop.fallbackFocus);

    expect(drawerResetBtn.focus).not.toHaveBeenCalled();
    expect(menuBtnFocus).toHaveBeenCalledTimes(1);
    expect(getOverlayDebugState().stackDepth).toBe(0);
  });

  it("ignores document.body / documentElement as previousFocus so stacked fallback focus still runs", () => {
    const fakeBody = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
    const fakeRoot = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
    // @ts-expect-error minimal document stub for node test env
    globalThis.document = { body: fakeBody, documentElement: fakeRoot, querySelector: () => null };

    const outerFocus = vi.fn();
    const menuBtnFocus = vi.fn();
    const outerEl = { focus: outerFocus, isConnected: true } as unknown as HTMLElement;
    const innerEl = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
    const menuBtn = { focus: menuBtnFocus, isConnected: true } as unknown as HTMLElement;

    const outerId = pushModalOverlay({ current: outerEl }, menuBtn);
    const innerId = pushModalOverlay({ current: innerEl }, fakeBody);

    // Closing inner overlay whose previousFocus was document.body must focus outer overlay container
    const innerPop = popModalOverlay(innerId);
    restoreOverlayFocus(innerPop.previousFocus, innerPop.fallbackFocus);
    expect(fakeBody.focus).not.toHaveBeenCalled();
    expect(outerFocus).toHaveBeenCalledTimes(1);

    // When outer closes with document.body as previousFocus but a real fallbackFocus, restore fallbackFocus
    popModalOverlay(outerId);
    restoreOverlayFocus(fakeRoot, menuBtn);
    expect(fakeRoot.focus).not.toHaveBeenCalled();
    expect(menuBtnFocus).toHaveBeenCalledTimes(1);
    expect(getOverlayDebugState().stackDepth).toBe(0);
  });

  it("restores focus via a fallback element or getter when previousFocus is disconnected", () => {
    const deletedButton = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;
    const createBtnFocus = vi.fn();
    const createButton = { focus: createBtnFocus, isConnected: true } as unknown as HTMLElement;

    // Element fallback
    restoreOverlayFocus(deletedButton, createButton);
    expect(deletedButton.focus).not.toHaveBeenCalled();
    expect(createBtnFocus).toHaveBeenCalledTimes(1);

    // Lazy getter fallback (e.g. resolving next card or page primary button after deletion)
    const fallbackGetter = vi.fn(() => createButton);
    restoreOverlayFocus(deletedButton, fallbackGetter);
    expect(fallbackGetter).toHaveBeenCalledTimes(1);
    expect(createBtnFocus).toHaveBeenCalledTimes(2);

    // Disconnected or disabled fallback is ignored safely
    const disabledButton = {
      focus: vi.fn(),
      isConnected: true,
      hasAttribute: (attr: string) => attr === "disabled",
    } as unknown as HTMLElement;
    restoreOverlayFocus(deletedButton, () => disabledButton);
    expect(disabledButton.focus).not.toHaveBeenCalled();

    // Connected previousFocus still takes precedence over fallback getter without invoking it
    const liveButton = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
    const unusedGetter = vi.fn(() => createButton);
    restoreOverlayFocus(liveButton, unusedGetter);
    expect(liveButton.focus).toHaveBeenCalledTimes(1);
    expect(unusedGetter).not.toHaveBeenCalled();
  });

  it("distinguishes boards inside the topmost modal drawer from boards blocked by an overlay above them", () => {
    const insideBoard = {} as unknown as Element;
    const backgroundBoard = {} as unknown as Element;
    const drawerContainer = {
      contains: (el: Element) => el === insideBoard,
    } as unknown as HTMLElement;
    const deleteDialogContainer = {
      contains: () => false,
    } as unknown as HTMLElement;

    expect(isBlockedByModalOverlay(insideBoard)).toBe(false);
    expect(isBlockedByModalOverlay(backgroundBoard)).toBe(false);

    // Drawer on top: board inside drawer is NOT blocked; background page board IS blocked
    const drawerId = pushModalOverlay({ current: drawerContainer }, null);
    expect(isBlockedByModalOverlay(insideBoard)).toBe(false);
    expect(isBlockedByModalOverlay(backgroundBoard)).toBe(true);

    // DeleteDialog stacked above drawer: now even the drawer's board IS blocked
    const dialogId = pushModalOverlay({ current: deleteDialogContainer }, null);
    expect(isBlockedByModalOverlay(insideBoard)).toBe(true);
    expect(isBlockedByModalOverlay(backgroundBoard)).toBe(true);

    popModalOverlay(dialogId);
    expect(isBlockedByModalOverlay(insideBoard)).toBe(false);
    popModalOverlay(drawerId);
    expect(isBlockedByModalOverlay(backgroundBoard)).toBe(false);
  });

  it("prefers checkVisibility in getVisibleFocusables and memoizes ancestor fallback up to container", () => {
    const getComputedStyle = vi.fn(() => ({ display: "block", visibility: "visible" }));
    globalThis.window = { getComputedStyle } as unknown as Window & typeof globalThis;

    // 1. checkVisibility fast path skips getComputedStyle entirely
    const visibleCheck = vi.fn(() => true);
    const hiddenCheck = vi.fn(() => false);
    const btnA = { hidden: false, checkVisibility: visibleCheck } as unknown as HTMLElement;
    const btnB = { hidden: false, checkVisibility: hiddenCheck } as unknown as HTMLElement;
    const btnHiddenAttr = {
      hidden: true,
      checkVisibility: visibleCheck,
    } as unknown as HTMLElement;
    const fastContainer = {
      querySelectorAll: () => [btnA, btnB, btnHiddenAttr],
    } as unknown as HTMLElement;

    expect(getVisibleFocusables(fastContainer)).toEqual([btnA]);
    expect(visibleCheck).toHaveBeenCalledWith({ checkOpacity: false, checkVisibilityCSS: true });
    expect(hiddenCheck).toHaveBeenCalledWith({ checkOpacity: false, checkVisibilityCSS: true });
    expect(getComputedStyle).not.toHaveBeenCalled();

    // 2. Fallback path memoizes shared ancestors and never walks above container to <html>
    const fakeHtml = { hidden: false, parentElement: null } as unknown as HTMLElement;
    const fakeBody = { hidden: false, parentElement: fakeHtml } as unknown as HTMLElement;
    const modalContainer = {
      hidden: false,
      parentElement: fakeBody,
      querySelectorAll: () => [child1, child2, childInHiddenGroup],
    } as unknown as HTMLElement;
    const sharedGroup = {
      hidden: false,
      parentElement: modalContainer,
    } as unknown as HTMLElement;
    const hiddenGroup = {
      hidden: false,
      parentElement: modalContainer,
    } as unknown as HTMLElement;
    const child1 = { hidden: false, parentElement: sharedGroup } as unknown as HTMLElement;
    const child2 = { hidden: false, parentElement: sharedGroup } as unknown as HTMLElement;
    const childInHiddenGroup = {
      hidden: false,
      parentElement: hiddenGroup,
    } as unknown as HTMLElement;

    const styleCounts = new Map<HTMLElement, number>();
    const fallbackGetComputedStyle = vi.fn((el: HTMLElement) => {
      styleCounts.set(el, (styleCounts.get(el) ?? 0) + 1);
      if (el === hiddenGroup) {
        return { display: "none", visibility: "visible" } as CSSStyleDeclaration;
      }
      return { display: "block", visibility: "visible" } as CSSStyleDeclaration;
    });
    globalThis.window = {
      getComputedStyle: fallbackGetComputedStyle,
    } as unknown as Window & typeof globalThis;

    expect(getVisibleFocusables(modalContainer)).toEqual([child1, child2]);
    // Shared group and modal container are each inspected at most once, and ancestors above container never
    expect(styleCounts.get(sharedGroup)).toBe(1);
    expect(styleCounts.get(modalContainer)).toBe(1);
    expect(styleCounts.get(fakeBody)).toBeUndefined();
    expect(styleCounts.get(fakeHtml)).toBeUndefined();
  });

  it("reference-counts #root inert and aria-hidden across single and nested portal overlays and restores prior state", () => {
    const attrs = new Map<string, string>();
    const portalOuter = {} as unknown as HTMLElement;
    const portalInner = {} as unknown as HTMLElement;
    const insideRootOverlay = {} as unknown as HTMLElement;

    const fakeRoot = {
      inert: false,
      contains: (node: Node | null) => node === insideRootOverlay,
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value);
      },
      removeAttribute: (name: string) => {
        attrs.delete(name);
      },
    } as unknown as HTMLElement;

    globalThis.document = {
      body: { style: { overflow: "" } },
      getElementById: (id: string) => (id === "root" ? fakeRoot : null),
      querySelector: () => null,
    } as unknown as Document;

    // An overlay mounted inside #root must NOT mark #root inert or aria-hidden
    const inRootId = pushModalOverlay({ current: insideRootOverlay });
    expect(fakeRoot.inert).toBe(false);
    expect(attrs.has("aria-hidden")).toBe(false);
    expect(getOverlayDebugState().rootInertCount).toBe(0);
    popModalOverlay(inRootId);
    expect(getOverlayDebugState().rootInertCount).toBe(0);

    // First portal overlay marks #root inert + aria-hidden="true"
    const outerId = pushModalOverlay({ current: portalOuter });
    expect(fakeRoot.inert).toBe(true);
    expect(attrs.get("aria-hidden")).toBe("true");
    expect(getOverlayDebugState().rootInertCount).toBe(1);

    // Nested portal overlay increments ref count without clobbering saved state
    const innerId = pushModalOverlay({ current: portalInner });
    expect(fakeRoot.inert).toBe(true);
    expect(attrs.get("aria-hidden")).toBe("true");
    expect(getOverlayDebugState().rootInertCount).toBe(2);

    // Popping inner overlay keeps #root inert for outer overlay
    popModalOverlay(innerId);
    expect(fakeRoot.inert).toBe(true);
    expect(attrs.get("aria-hidden")).toBe("true");
    expect(getOverlayDebugState().rootInertCount).toBe(1);

    // Popping outer overlay restores original inert=false and removes aria-hidden
    popModalOverlay(outerId);
    expect(fakeRoot.inert).toBe(false);
    expect(attrs.has("aria-hidden")).toBe(false);
    expect(getOverlayDebugState().rootInertCount).toBe(0);

    // Preserves pre-existing #root inert / aria-hidden values on restore
    fakeRoot.inert = true;
    attrs.set("aria-hidden", "false");
    const preservedId = pushModalOverlay();
    expect(fakeRoot.inert).toBe(true);
    expect(attrs.get("aria-hidden")).toBe("true");
    expect(getOverlayDebugState().rootInertCount).toBe(1);
    popModalOverlay(preservedId);
    expect(fakeRoot.inert).toBe(true);
    expect(attrs.get("aria-hidden")).toBe("false");
    expect(getOverlayDebugState().rootInertCount).toBe(0);
  });
});
