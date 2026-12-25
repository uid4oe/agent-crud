import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

describe("ErrorBoundary", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("renders children normally when no error has occurred", () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary>
        <div>Healthy workspace</div>
      </ErrorBoundary>,
    );

    expect(html).toContain("Healthy workspace");
    expect(html).not.toContain('role="alert"');
  });

  it("renders accessible alert fallback UI with aria-hidden icons and Reload Application label", () => {
    const boundary = new ErrorBoundary({ children: <div>Child</div> });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error("Render crash"));

    const html = renderToStaticMarkup(boundary.render());

    expect(html).toContain('role="alert"');
    expect(html).toContain("h-full overflow-y-auto");
    expect(html).toContain("my-auto");
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Render crash");
    expect(html).toContain("Reload Application");

    const svgMatches = html.match(/<svg\b[^>]*>/g) ?? [];
    expect(svgMatches).toHaveLength(2);
    for (const svgTag of svgMatches) {
      expect(svgTag).toContain('aria-hidden="true"');
    }
  });

  it("renders custom fallback node when provided", () => {
    const boundary = new ErrorBoundary({
      children: <div>Child</div>,
      fallback: <div data-custom-fallback="true">Custom recovery view</div>,
    });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error("Crash"));

    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain('data-custom-fallback="true"');
    expect(html).toContain("Custom recovery view");
    expect(html).not.toContain("Something went wrong");
  });

  it("uses Try Again label and invokes onReset without reloading window when onReset is supplied", () => {
    const onReset = vi.fn();
    const boundary = new ErrorBoundary({
      children: <div>Child</div>,
      onReset,
    });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error("Recoverable crash"));

    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain("Try Again");
    expect(html).not.toContain("Reload Application");

    const setStateSpy = vi.spyOn(boundary, "setState").mockImplementation(() => {});
    boundary.handleReset();

    expect(setStateSpy).toHaveBeenCalledWith({ hasError: false, error: null });
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("preserves ?demo=true on full-page reload when onReset is omitted", () => {
    const locationMock = {
      href: "http://localhost:5173/tasks?demo=true&priority=high",
      search: "?demo=true&priority=high",
    };
    globalThis.window = { location: locationMock } as unknown as Window & typeof globalThis;

    const boundary = new ErrorBoundary({ children: <div>Child</div> });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error("Fatal crash"));
    vi.spyOn(boundary, "setState").mockImplementation(() => {});

    boundary.handleReset();
    expect(locationMock.href).toBe("/?demo=true");

    locationMock.href = "http://localhost:5173/tasks";
    locationMock.search = "";
    boundary.handleReset();
    expect(locationMock.href).toBe("/");
  });

  it("logs full error details in componentDidCatch and formats safe bounded messages for prod and dev", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const boundary = new ErrorBoundary({ children: <div>Child</div> });
    const err = new Error("Sensitive internal SQL trace");
    const info = { componentStack: "\n    at BrokenPanel" };

    boundary.componentDidCatch(err, info);
    expect(consoleErrorSpy).toHaveBeenCalledWith("ErrorBoundary caught:", err, info);

    // Production hides raw error internals behind a generic safe message
    expect(ErrorBoundary.getSafeErrorMessage(err, true)).toBe(
      "An unexpected error occurred. Try reloading the page.",
    );
    expect(ErrorBoundary.getSafeErrorMessage(null, true)).toBe(
      "An unexpected error occurred. Try reloading the page.",
    );

    // Dev shows concise bounded messages and falls back on blank errors
    expect(ErrorBoundary.getSafeErrorMessage(err, false)).toBe("Sensitive internal SQL trace");
    expect(ErrorBoundary.getSafeErrorMessage(new Error("   "), false)).toBe(
      "An unexpected error occurred.",
    );
    expect(ErrorBoundary.getSafeErrorMessage(null, false)).toBe("An unexpected error occurred.");

    const longMessage = "X".repeat(350);
    const bounded = ErrorBoundary.getSafeErrorMessage(new Error(longMessage), false);
    expect(bounded.length).toBe(201);
    expect(bounded.endsWith("…")).toBe(true);
  });
});
