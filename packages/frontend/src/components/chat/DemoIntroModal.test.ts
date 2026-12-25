import { afterEach, describe, expect, it } from "vitest";
import {
  computeDemoIntroCountdown,
  DEMO_INTRO_STORAGE_KEY,
  markDemoIntroSeen,
  resetDemoIntroSeenForTests,
  shouldShowDemoIntro,
} from "./demo-intro";

function installMockWindow(storage?: {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}) {
  const store = new Map<string, string>();
  const sessionStorage = storage ?? {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  // @ts-expect-error minimal window stub for node test env
  globalThis.window = { sessionStorage };
  return store;
}

describe("DemoIntroModal helpers", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    resetDemoIntroSeenForTests();
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("never shows outside demo mode or without window", () => {
    expect(shouldShowDemoIntro(true)).toBe(false);
    installMockWindow();
    expect(shouldShowDemoIntro(false)).toBe(false);
  });

  it("shows once per browser session and persists seen flag to sessionStorage", () => {
    const store = installMockWindow();
    expect(shouldShowDemoIntro(true)).toBe(true);

    markDemoIntroSeen();
    expect(store.get(DEMO_INTRO_STORAGE_KEY)).toBe("1");
    expect(shouldShowDemoIntro(true)).toBe(false);

    // Simulating a reload in the same tab where sessionStorage retains the key
    resetDemoIntroSeenForTests();
    store.set(DEMO_INTRO_STORAGE_KEY, "1");
    expect(shouldShowDemoIntro(true)).toBe(false);
  });

  it("falls back to the in-memory guard when sessionStorage throws", () => {
    installMockWindow({
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    });

    expect(shouldShowDemoIntro(true)).toBe(true);
    markDemoIntroSeen();
    expect(shouldShowDemoIntro(true)).toBe(false);
  });

  it("computes clamped countdown seconds", () => {
    expect(computeDemoIntroCountdown(4000, 4000)).toEqual({ secondsLeft: 4 });
    expect(computeDemoIntroCountdown(2500, 4000)).toEqual({ secondsLeft: 3 });
    expect(computeDemoIntroCountdown(100, 4000)).toEqual({ secondsLeft: 1 });
    expect(computeDemoIntroCountdown(0, 4000)).toEqual({ secondsLeft: 1 });
    expect(computeDemoIntroCountdown(-250, 4000)).toEqual({ secondsLeft: 1 });
    expect(computeDemoIntroCountdown(6000, 4000)).toEqual({ secondsLeft: 4 });
  });
});
