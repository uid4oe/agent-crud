import { type RefObject, useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export type OverlayFocusTarget = HTMLElement | (() => HTMLElement | null) | null | undefined;

interface ModalOverlayEntry {
  id: symbol;
  containerRef?: RefObject<HTMLElement | null>;
  previousFocus?: HTMLElement | null;
  fallbackFocus?: HTMLElement | null;
  inertsRoot: boolean;
}

const modalStack: ModalOverlayEntry[] = [];
let scrollLockCount = 0;
let savedBodyOverflow: string | null = null;
let rootInertCount = 0;
let inertRootElement: HTMLElement | null = null;
let savedRootInert: boolean | undefined;
let savedRootAriaHidden: string | null = null;

function getAppRootElement(): HTMLElement | null {
  if (typeof document === "undefined" || typeof document.getElementById !== "function") {
    return null;
  }
  return document.getElementById("root");
}

function shouldInertRoot(root: HTMLElement, container: HTMLElement | null | undefined): boolean {
  if (!container) return true;
  if (typeof root.contains === "function" && root.contains(container)) {
    return false;
  }
  return true;
}

function acquireRootInert(root: HTMLElement): void {
  if (rootInertCount === 0) {
    inertRootElement = root;
    savedRootInert = "inert" in root ? Boolean(root.inert) : undefined;
    savedRootAriaHidden =
      typeof root.getAttribute === "function" ? root.getAttribute("aria-hidden") : null;
    if ("inert" in root) {
      root.inert = true;
    }
    if (typeof root.setAttribute === "function") {
      root.setAttribute("aria-hidden", "true");
    }
  }
  rootInertCount += 1;
}

function releaseRootInert(): void {
  if (rootInertCount === 0) return;
  rootInertCount -= 1;
  if (rootInertCount === 0) {
    const root = inertRootElement ?? getAppRootElement();
    if (root) {
      if (savedRootInert !== undefined && "inert" in root) {
        root.inert = savedRootInert;
      }
      if (savedRootAriaHidden === null) {
        if (typeof root.removeAttribute === "function") {
          root.removeAttribute("aria-hidden");
        }
      } else if (typeof root.setAttribute === "function") {
        root.setAttribute("aria-hidden", savedRootAriaHidden);
      }
    }
    inertRootElement = null;
    savedRootInert = undefined;
    savedRootAriaHidden = null;
  }
}

function isNodeSelfVisible(node: HTMLElement): boolean {
  if (node.hidden) return false;
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function isElementVisible(
  el: HTMLElement,
  container: HTMLElement,
  cache: Map<HTMLElement, boolean>,
): boolean {
  if (el.hidden) return false;
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
  }

  const visited: HTMLElement[] = [];
  let curr: HTMLElement | null = el;
  let visible = true;

  while (curr) {
    const cached = cache.get(curr);
    if (cached !== undefined) {
      visible = cached;
      break;
    }
    visited.push(curr);
    if (!isNodeSelfVisible(curr)) {
      visible = false;
      break;
    }
    if (curr === container) break;
    curr = curr.parentElement;
  }

  for (const node of visited) {
    cache.set(node, visible);
  }
  return visible;
}

export function getVisibleFocusables(container: HTMLElement): HTMLElement[] {
  const cache = new Map<HTMLElement, boolean>();
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) =>
    isElementVisible(el, container, cache),
  );
}

function isRestorableFocus(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (typeof el.hasAttribute === "function" && el.hasAttribute("disabled")) {
    return false;
  }
  if (
    typeof document !== "undefined" &&
    (el === document.body || el === document.documentElement)
  ) {
    return false;
  }
  return true;
}

function resolveFocusTarget(target: OverlayFocusTarget): HTMLElement | null {
  if (!target) return null;
  return typeof target === "function" ? target() : target;
}

export function pushModalOverlay(
  containerRef?: RefObject<HTMLElement | null>,
  previousFocus: HTMLElement | null = null,
): symbol {
  const id = Symbol("modal-overlay");
  const root = getAppRootElement();
  const inertsRoot = Boolean(root && shouldInertRoot(root, containerRef?.current));
  if (inertsRoot && root) {
    acquireRootInert(root);
  }
  modalStack.push({ id, containerRef, previousFocus, fallbackFocus: null, inertsRoot });
  return id;
}

export function popModalOverlay(id: symbol): {
  wasTop: boolean;
  previousFocus: HTMLElement | null;
  fallbackFocus: HTMLElement | null;
} {
  for (let i = modalStack.length - 1; i >= 0; i--) {
    if (modalStack[i].id === id) {
      const wasTop = i === modalStack.length - 1;
      const [removed] = modalStack.splice(i, 1);
      if (removed.inertsRoot) {
        releaseRootInert();
      }
      if (!wasTop && i < modalStack.length) {
        const inherited =
          (isRestorableFocus(removed.previousFocus) ? removed.previousFocus : null) ??
          (isRestorableFocus(removed.fallbackFocus) ? removed.fallbackFocus : null);
        if (inherited) {
          modalStack[i].fallbackFocus = inherited;
        }
      }
      return {
        wasTop,
        previousFocus: removed.previousFocus ?? null,
        fallbackFocus: removed.fallbackFocus ?? null,
      };
    }
  }
  return { wasTop: false, previousFocus: null, fallbackFocus: null };
}

export function isTopModalOverlay(id: symbol): boolean {
  return modalStack.length > 0 && modalStack[modalStack.length - 1].id === id;
}

export function restoreOverlayFocus(
  previousFocus: HTMLElement | null,
  fallbackFocus: OverlayFocusTarget = null,
): void {
  if (isRestorableFocus(previousFocus)) {
    previousFocus.focus();
    return;
  }
  if (modalStack.length > 0) {
    const top = modalStack[modalStack.length - 1];
    const container = top.containerRef?.current;
    if (container && container.isConnected !== false) {
      container.focus();
      return;
    }
  }
  const resolvedFallback = resolveFocusTarget(fallbackFocus);
  if (isRestorableFocus(resolvedFallback)) {
    resolvedFallback.focus();
  }
}

export function hasOpenModalOverlay(): boolean {
  if (modalStack.length > 0) return true;
  if (typeof document !== "undefined") {
    return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
  }
  return false;
}

export function isBlockedByModalOverlay(element: Element | null): boolean {
  if (modalStack.length > 0) {
    const top = modalStack[modalStack.length - 1];
    const container = top.containerRef?.current;
    if (
      element &&
      container &&
      typeof container.contains === "function" &&
      container.contains(element)
    ) {
      return false;
    }
    return true;
  }
  if (typeof document !== "undefined") {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    if (!dialog) return false;
    if (element && typeof dialog.contains === "function" && dialog.contains(element)) {
      return false;
    }
    return true;
  }
  return false;
}

export function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined") return () => {};
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLockCount = Math.max(0, scrollLockCount - 1);
    if (scrollLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow ?? "";
      savedBodyOverflow = null;
    }
  };
}

export function getOverlayDebugState(): {
  stackDepth: number;
  scrollLockCount: number;
  rootInertCount: number;
} {
  return { stackDepth: modalStack.length, scrollLockCount, rootInertCount };
}

interface UseModalOverlayOptions {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  dismissible?: boolean;
  lockScroll?: boolean;
  fallbackFocus?: OverlayFocusTarget;
}

/**
 * Coordinates modal stack order (so Escape closes only the topmost overlay),
 * reference-counted body scroll locking, keyboard focus trapping, and focus restoration.
 */
export function useModalOverlay({
  open,
  containerRef,
  onClose,
  dismissible = true,
  lockScroll = true,
  fallbackFocus,
}: UseModalOverlayOptions): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  const fallbackFocusRef = useRef(fallbackFocus);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
    fallbackFocusRef.current = fallbackFocus;
  }, [onClose, dismissible, fallbackFocus]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const capturedFocus = isRestorableFocus(activeEl) ? activeEl : null;
    previousFocusRef.current = capturedFocus;

    const overlayId = pushModalOverlay(containerRef, capturedFocus);
    const releaseScrollLock = lockScroll ? acquireBodyScrollLock() : () => {};

    const focusInitial = () => {
      if (!isTopModalOverlay(overlayId)) return;
      const container = containerRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusables = getVisibleFocusables(container);
      const preferred = focusables.find((el) => !el.hasAttribute("data-dialog-close"));
      const target = preferred ?? focusables[0] ?? container;
      target.focus();
    };

    const rafId = requestAnimationFrame(focusInitial);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isTopModalOverlay(overlayId)) return;

      if (e.key === "Escape") {
        if (document.body?.dataset?.kanbanDragging === "true") return;
        e.preventDefault();
        e.stopPropagation();
        if (dismissibleRef.current) {
          onCloseRef.current();
        }
        return;
      }

      if (e.key === "Tab") {
        const container = containerRef.current;
        if (!container) return;
        const focusables = getVisibleFocusables(container);

        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || active === container || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", handleKeyDown);
      const {
        wasTop,
        previousFocus,
        fallbackFocus: inheritedFallback,
      } = popModalOverlay(overlayId);
      releaseScrollLock();

      if (wasTop) {
        restoreOverlayFocus(previousFocus ?? previousFocusRef.current, () =>
          isRestorableFocus(inheritedFallback)
            ? inheritedFallback
            : resolveFocusTarget(fallbackFocusRef.current),
        );
      }
      previousFocusRef.current = null;
    };
  }, [open, containerRef, lockScroll]);
}
