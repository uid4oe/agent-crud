import { ValidationError } from "./errors/index.js";

const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export function isValidIsoDateString(value: string): boolean {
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

export function parseIsoDate(value: string, fieldName: string): Date {
  const trimmed = value.trim();
  if (!isValidIsoDateString(trimmed)) {
    throw new ValidationError(
      `Invalid ${fieldName}: expected ISO 8601 date string (YYYY-MM-DD or full ISO timestamp)`,
      { field: fieldName, value },
    );
  }
  return new Date(trimmed);
}
