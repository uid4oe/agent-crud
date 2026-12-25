export function findScrollContainer(
  element: HTMLElement | null,
  selector: string,
): HTMLElement | null {
  if (!element) return null;
  if (typeof element.closest === "function") {
    const marked = element.closest<HTMLElement>(selector);
    if (marked) return marked;
  }

  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return null;
  }

  const body = typeof document !== "undefined" ? document.body : null;
  const documentElement = typeof document !== "undefined" ? document.documentElement : null;

  let parent = element.parentElement;
  while (parent && parent !== body && parent !== documentElement) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") {
      return parent;
    }
    parent = parent.parentElement;
  }

  return null;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function isCoarsePointer(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

export function getScrollBehavior(instant = false): ScrollBehavior {
  return instant || prefersReducedMotion() ? "auto" : "smooth";
}

export function escapeCssAttr(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&").replace(/[\0\n\r\f]/g, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return `\\${code.toString(16)} `;
  });
}
