interface TagSpec {
  open: string;
  close: string;
  isJson: boolean;
}

const PROTOCOL_TAGS: readonly TagSpec[] = [
  { open: "<routing-info>", close: "</routing-info>", isJson: false },
  { open: "<task-card>", close: "</task-card>", isJson: true },
  { open: "<note-card>", close: "</note-card>", isJson: true },
  { open: "<goal-card>", close: "</goal-card>", isJson: true },
  { open: "<agent-trace>", close: "</agent-trace>", isJson: true },
];

function skipWhitespace(input: string, index: number): number {
  let i = index;
  while (i < input.length && /\s/.test(input[i])) {
    i++;
  }
  return i;
}

function findBalancedJsonEnd(input: string, startIndex: number): number {
  let i = skipWhitespace(input, startIndex);
  if (i >= input.length || (input[i] !== "{" && input[i] !== "[")) {
    return -1;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }

  return -1;
}

const CLOSE_INCOMPLETE = -1;
const CLOSE_ABORTED = -2;

function toAsciiLowerCase(input: string): string {
  // Fold only ASCII A-Z so UTF-16 length never expands (e.g. U+0130 'İ' stays length 1).
  return input.replace(/[A-Z]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32));
}

function findFallbackCloseEnd(
  input: string,
  bodyStart: number,
  spec: TagSpec,
  caseInsensitive = false,
): number {
  const haystack = caseInsensitive ? toAsciiLowerCase(input) : input;
  const closeIdx = haystack.indexOf(spec.close, bodyStart);
  const nextOpenIdx = haystack.indexOf(spec.open, bodyStart);
  if (nextOpenIdx !== -1 && (closeIdx === -1 || nextOpenIdx < closeIdx)) {
    return CLOSE_ABORTED;
  }
  if (closeIdx === -1) {
    return CLOSE_INCOMPLETE;
  }
  return closeIdx + spec.close.length;
}

function findCloseOutsideJsonStrings(
  input: string,
  bodyStart: number,
  spec: TagSpec,
  caseInsensitive = false,
): number {
  const firstNonWs = skipWhitespace(input, bodyStart);
  if (firstNonWs >= input.length || (input[firstNonWs] !== "{" && input[firstNonWs] !== "[")) {
    return findFallbackCloseEnd(input, bodyStart, spec, caseInsensitive);
  }

  const haystack = caseInsensitive ? toAsciiLowerCase(input) : input;
  let inString = false;
  let escaped = false;

  for (let i = firstNonWs; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (haystack.startsWith(spec.open, i)) {
      return CLOSE_ABORTED;
    }

    if (haystack.startsWith(spec.close, i)) {
      return i + spec.close.length;
    }
  }

  return CLOSE_INCOMPLETE;
}

function findClosingTagEnd(
  input: string,
  bodyStart: number,
  spec: TagSpec,
  caseInsensitive = false,
): number {
  if (!spec.isJson) {
    return findFallbackCloseEnd(input, bodyStart, spec, caseInsensitive);
  }

  const jsonEnd = findBalancedJsonEnd(input, bodyStart);
  if (jsonEnd !== -1) {
    const afterWs = skipWhitespace(input, jsonEnd);
    const haystack = caseInsensitive ? toAsciiLowerCase(input) : input;
    if (haystack.startsWith(spec.close, afterWs)) {
      return afterWs + spec.close.length;
    }
    return findFallbackCloseEnd(input, afterWs, spec, caseInsensitive);
  }

  return findCloseOutsideJsonStrings(input, bodyStart, spec, caseInsensitive);
}

/**
 * Strip inline protocol tags (`<routing-info>`, `<task-card>`, `<note-card>`,
 * `<goal-card>`, `<agent-trace>`) from assistant responses using balanced-JSON
 * scanning for JSON-bearing tags so closing tag text inside JSON strings never
 * corrupts stripping.
 */
export function stripProtocolTags(content: string): string {
  if (!content) {
    return "";
  }

  let result = "";
  let cursor = 0;

  while (cursor < content.length) {
    let earliestIdx = -1;
    let earliestSpec: TagSpec | null = null;

    for (const spec of PROTOCOL_TAGS) {
      const idx = content.indexOf(spec.open, cursor);
      if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
        earliestIdx = idx;
        earliestSpec = spec;
      }
    }

    if (earliestIdx === -1 || !earliestSpec) {
      result += content.slice(cursor);
      break;
    }

    result += content.slice(cursor, earliestIdx);

    const bodyStart = earliestIdx + earliestSpec.open.length;
    const tagEnd = findClosingTagEnd(content, bodyStart, earliestSpec);

    if (tagEnd < 0) {
      result += earliestSpec.open;
      cursor = bodyStart;
    } else {
      cursor = tagEnd;
    }
  }

  return result.replace(/\n{3,}/g, "\n\n").trim();
}

const MAX_FORGED_TAG_BUFFER = 64 * 1024;
const ALL_PROTOCOL_MARKERS: readonly string[] = PROTOCOL_TAGS.flatMap((spec) => [
  spec.open,
  spec.close,
]);
const MAX_MARKER_LENGTH = Math.max(...ALL_PROTOCOL_MARKERS.map((marker) => marker.length));

/**
 * Stateful streaming sanitizer that strips spoofed protocol tag blocks
 * (`<routing-info>`, `<task-card>`, `<note-card>`, `<goal-card>`, `<agent-trace>`)
 * as well as stray opening/closing tags of those names across arbitrary chunk
 * boundaries before prose is streamed or persisted.
 */
export class StreamingProtocolTagSanitizer {
  private buffer = "";
  private activeTag: TagSpec | null = null;

  push(chunk: string): string {
    if (!chunk) {
      return "";
    }
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): string {
    return this.drain(true);
  }

  private drain(final: boolean): string {
    let output = "";

    while (this.buffer.length > 0) {
      if (this.activeTag) {
        const closeEnd = findClosingTagEnd(this.buffer, 0, this.activeTag, true);
        if (closeEnd >= 0) {
          this.buffer = this.buffer.slice(closeEnd);
          this.activeTag = null;
          continue;
        }

        if (closeEnd === CLOSE_ABORTED) {
          // A nested opening tag of the same type appeared before any close tag:
          // drop the unclosed outer opening tag immediately so streaming never stalls.
          this.activeTag = null;
          continue;
        }

        if (!final && this.buffer.length <= MAX_FORGED_TAG_BUFFER) {
          break;
        }

        // Unclosed or runaway forged opening tag: drop the opening tag itself
        // and re-scan buffered text so no stray protocol tag survives.
        this.activeTag = null;
        continue;
      }

      const ltIdx = this.buffer.indexOf("<");
      if (ltIdx === -1) {
        output += this.buffer;
        this.buffer = "";
        break;
      }

      if (ltIdx > 0) {
        output += this.buffer.slice(0, ltIdx);
        this.buffer = this.buffer.slice(ltIdx);
      }

      const prefix = toAsciiLowerCase(this.buffer.slice(0, MAX_MARKER_LENGTH));

      const openMatch = PROTOCOL_TAGS.find((spec) => prefix.startsWith(spec.open));
      if (openMatch) {
        this.buffer = this.buffer.slice(openMatch.open.length);
        this.activeTag = openMatch;
        continue;
      }

      const closeMatch = PROTOCOL_TAGS.find((spec) => prefix.startsWith(spec.close));
      if (closeMatch) {
        this.buffer = this.buffer.slice(closeMatch.close.length);
        continue;
      }

      if (
        !final &&
        this.buffer.length < MAX_MARKER_LENGTH &&
        ALL_PROTOCOL_MARKERS.some((marker) => marker.startsWith(prefix))
      ) {
        break;
      }

      output += this.buffer[0];
      this.buffer = this.buffer.slice(1);
    }

    return output;
  }
}

/**
 * Strip spoofed protocol tag blocks and stray protocol open/close tags from
 * raw model prose while preserving ordinary text and markup.
 */
export function sanitizeModelProse(content: string): string {
  if (!content) {
    return "";
  }
  const sanitizer = new StreamingProtocolTagSanitizer();
  return sanitizer.push(content) + sanitizer.flush();
}
