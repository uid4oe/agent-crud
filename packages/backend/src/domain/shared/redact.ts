const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /\b(?:sk|pk)-lf-[A-Za-z0-9_-]{6,}/g,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\bAIza[0-9A-Za-z_-]{12,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{12,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}/g,
];

const URL_CREDENTIALS_RE = /\b((?:postgres(?:ql)?|https?|redis|amqps?):\/\/)[^/\s:@]+:[^/\s@]+@/gi;

const DEFAULT_MAX_REDACT_DEPTH = 8;

/** Redact credential-shaped token values (API keys, Bearer tokens, PATs, URL credentials) from text. */
export function redactSecrets(value: string): string {
  let sanitized = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    sanitized = sanitized.replace(pattern, "[redacted]");
  }
  sanitized = sanitized.replace(URL_CREDENTIALS_RE, "$1[redacted]@");
  return sanitized;
}

function redactRecursive(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
  maxDepth: number,
): unknown {
  if (typeof value === "string") {
    return redactSecrets(value);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (seen.has(value)) {
    return "[circular]";
  }
  if (depth >= maxDepth) {
    return "[max-depth]";
  }

  seen.add(value);

  if (Array.isArray(value)) {
    const result = value.map((item) => redactRecursive(item, seen, depth + 1, maxDepth));
    seen.delete(value);
    return result;
  }

  if (value instanceof Error) {
    const result: Record<string, unknown> = {
      name: value.name,
      message: redactSecrets(value.message),
      ...(value.stack ? { stack: redactSecrets(value.stack) } : {}),
    };
    seen.delete(value);
    return result;
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    result[key] = redactRecursive(val, seen, depth + 1, maxDepth);
  }
  seen.delete(value);
  return result;
}

/** Recursively redact secrets from string fields inside arbitrary structured values. */
export function redactStructuredValue<T>(value: T, maxDepth = DEFAULT_MAX_REDACT_DEPTH): T {
  return redactRecursive(value, new WeakSet<object>(), 0, maxDepth) as T;
}

/**
 * Strip ANSI escape sequences (CSI, OSC, and 2-byte ESC) and neutralize ASCII/C1
 * control characters (CR, LF, TAB, NUL, etc.) so untrusted strings cannot forge
 * log lines or inject terminal escapes.
 */
export function sanitizeLogString(value: string): string {
  let result = "";
  let i = 0;

  while (i < value.length) {
    const code = value.charCodeAt(i);

    if (code === 0x1b) {
      const next = value.charCodeAt(i + 1);
      if (next === 0x5b) {
        i += 2;
        while (i < value.length && value.charCodeAt(i) >= 0x30 && value.charCodeAt(i) <= 0x3f) i++;
        while (i < value.length && value.charCodeAt(i) >= 0x20 && value.charCodeAt(i) <= 0x2f) i++;
        if (i < value.length && value.charCodeAt(i) >= 0x40 && value.charCodeAt(i) <= 0x7e) i++;
        continue;
      }
      if (next === 0x5d) {
        i += 2;
        while (i < value.length) {
          const ch = value.charCodeAt(i);
          if (ch === 0x07) {
            i++;
            break;
          }
          if (ch === 0x1b && value.charCodeAt(i + 1) === 0x5c) {
            i += 2;
            break;
          }
          i++;
        }
        continue;
      }
      if (next >= 0x40 && next <= 0x5f) {
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (code === 0x0a || code === 0x0d || code === 0x09) {
      result += " ";
      i++;
      continue;
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      i++;
      continue;
    }

    result += value[i];
    i++;
  }

  return result;
}
