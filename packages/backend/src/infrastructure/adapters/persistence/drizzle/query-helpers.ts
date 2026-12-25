export const MAX_SEARCH_LIMIT = 200;
export const MAX_LIST_LIMIT = 1000;

/**
 * Escape PostgreSQL ILIKE pattern metacharacters (`\`, `%`, `_`) so user
 * search input matches literally.
 */
export function escapeIlikePattern(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}

/**
 * Resolve a sort column from an explicit allowlist map using `Object.hasOwn`
 * so inherited prototype keys (`toString`, `constructor`, etc.) never match.
 */
export function resolveSortColumn<T>(
  sortMap: Record<string, T>,
  sortBy: string | undefined,
  fallback: T,
): T {
  if (sortBy && Object.hasOwn(sortMap, sortBy)) {
    return sortMap[sortBy];
  }
  return fallback;
}

/** Clamp requested list pagination limits to a safe upper bound. */
export function clampListLimit(requestedLimit?: number, defaultLimit = 50): number {
  const raw = requestedLimit ?? defaultLimit;
  if (!Number.isFinite(raw) || raw < 1) {
    return defaultLimit;
  }
  return Math.min(Math.floor(raw), MAX_LIST_LIMIT);
}
