/**
 * Type-safe environment variable access
 */

function isDemoModeEnabled(): boolean {
  if (import.meta.env.VITE_DEMO_MODE === "true") {
    return true;
  }
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    return params.get("demo") === "true";
  }
  return false;
}

export const env = {
  API_URL: import.meta.env.VITE_API_URL || "http://localhost:3000/trpc",
  DEMO_MODE: isDemoModeEnabled(),
} as const;
