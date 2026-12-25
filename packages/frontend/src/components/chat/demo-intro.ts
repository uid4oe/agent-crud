import { env } from "../../config";

export const DEMO_INTRO_STORAGE_KEY = "agent-crud:demo-intro-seen";
export const DEFAULT_DEMO_INTRO_SECONDS = 4;

let hasSeenIntroInMemory = false;

export function shouldShowDemoIntro(isDemoMode: boolean = env.DEMO_MODE): boolean {
  if (!isDemoMode || hasSeenIntroInMemory || typeof window === "undefined") {
    return false;
  }
  try {
    return window.sessionStorage.getItem(DEMO_INTRO_STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markDemoIntroSeen(): void {
  hasSeenIntroInMemory = true;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(DEMO_INTRO_STORAGE_KEY, "1");
  } catch {
    // Ignore storage quota / privacy-mode errors; in-memory guard still prevents re-opening
  }
}

export function resetDemoIntroSeenForTests(): void {
  hasSeenIntroInMemory = false;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(DEMO_INTRO_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function computeDemoIntroCountdown(
  remainingMs: number,
  totalMs: number,
): { secondsLeft: number } {
  const safeTotal = Math.max(1, totalMs);
  const clampedRemaining = Math.max(0, Math.min(safeTotal, remainingMs));
  return {
    secondsLeft: Math.max(1, Math.ceil(clampedRemaining / 1000)),
  };
}
