const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

const CALENDAR_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:$|T00:00(?::00(?:\.0+)?)?(?:Z|\+00:00|-00:00)$)/;

function buildLocalCalendarDate(year: number, month: number, day: number): Date {
  const local = new Date(year, month - 1, day);
  if (local.getFullYear() === year && local.getMonth() === month - 1 && local.getDate() === day) {
    return local;
  }
  return new Date(Number.NaN);
}

/**
 * Validate an ISO 8601 calendar date (`YYYY-MM-DD`) or full ISO timestamp,
 * rejecting impossible calendar dates such as `2026-02-30`.
 */
export function isValidIsoDate(value: string): boolean {
  const trimmed = value.trim();
  if (!ISO_DATE_REGEX.test(trimmed)) {
    return false;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }

  const [year, month, day] = trimmed.slice(0, 10).split("-").map(Number);
  const dateOnly = new Date(Date.UTC(year, month - 1, day));
  return (
    dateOnly.getUTCFullYear() === year &&
    dateOnly.getUTCMonth() + 1 === month &&
    dateOnly.getUTCDate() === day
  );
}

/**
 * Parse a calendar date string into local midnight, avoiding UTC midnight
 * off-by-one shifts across western timezones.
 */
export function parseLocalCalendarDate(dateStr: string): Date {
  const trimmed = dateStr.trim();
  if (!trimmed) return new Date(Number.NaN);

  const match = CALENDAR_DATE_PATTERN.exec(trimmed);
  if (match) {
    return buildLocalCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Number.NaN);
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Format an ISO or YYYY-MM-DD date string for `<input type="date">` in local time.
 */
export function toDateInputValue(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const trimmed = dateStr.trim();
  if (!trimmed) return "";

  const match = CALENDAR_DATE_PATTERN.exec(trimmed);
  if (match) {
    const valid = buildLocalCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (Number.isNaN(valid.getTime())) return "";
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "";
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatCalendarDate(dateStr: string): string {
  const date = parseLocalCalendarDate(dateStr);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatDueDate(
  dateStr: string,
  referenceDate: Date = new Date(),
): { text: string; isOverdue: boolean; isSoon: boolean } {
  const due = parseLocalCalendarDate(dateStr);
  if (Number.isNaN(due.getTime()) || Number.isNaN(referenceDate.getTime())) {
    return { text: "", isOverdue: false, isSoon: false };
  }

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86_400_000);

  if (diffDays < 0) {
    return { text: `${Math.abs(diffDays)}d overdue`, isOverdue: true, isSoon: false };
  }
  if (diffDays === 0) {
    return { text: "Due today", isOverdue: false, isSoon: true };
  }
  if (diffDays === 1) {
    return { text: "Due tomorrow", isOverdue: false, isSoon: true };
  }
  if (diffDays <= 7) {
    return { text: `Due in ${diffDays}d`, isOverdue: false, isSoon: true };
  }

  const formatOptions: Intl.DateTimeFormatOptions =
    due.getFullYear() !== today.getFullYear()
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" };

  return {
    text: due.toLocaleDateString(undefined, formatOptions),
    isOverdue: false,
    isSoon: false,
  };
}
