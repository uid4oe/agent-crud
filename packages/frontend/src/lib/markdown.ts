const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;
const UNICODE_PUNCTUATION = /[\p{P}\p{S}]/u;

interface LineSpan {
  start: number;
  end: number;
  nextStart: number;
}

interface OpenFence {
  char: "`" | "~";
  len: number;
  openLineIdx: number;
}

interface OpenDelimiter {
  char: "*" | "_" | "~";
  count: number;
  origCount: number;
  canClose: boolean;
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function isPunctuation(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  return ASCII_PUNCTUATION.test(ch) || UNICODE_PUNCTUATION.test(ch);
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function splitLineSpans(text: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let i = 0;
  while (i <= text.length) {
    const nl = text.indexOf("\n", i);
    if (nl === -1) {
      spans.push({ start: i, end: text.length, nextStart: text.length });
      break;
    }
    const end = nl > i && text[nl - 1] === "\r" ? nl - 1 : nl;
    spans.push({ start: i, end, nextStart: nl + 1 });
    i = nl + 1;
    if (i === text.length) {
      spans.push({ start: i, end: i, nextStart: i });
      break;
    }
  }
  return spans;
}

function skipInlineCodeSpan(text: string, start: number): number {
  let i = start;
  while (i < text.length && text[i] === "`") i++;
  const tickCount = i - start;
  let j = i;
  while (j < text.length) {
    if (text[j] === "`") {
      const runStart = j;
      while (j < text.length && text[j] === "`") j++;
      if (j - runStart === tickCount) {
        return j;
      }
    } else {
      j++;
    }
  }
  return text.length;
}

interface LinkDelimiterIndex {
  bracketPairs: Map<number, number>;
  parenPairs: Map<number, number>;
}

function buildLinkDelimiterIndex(text: string): LinkDelimiterIndex {
  const bracketPairs = new Map<number, number>();
  const parenPairs = new Map<number, number>();
  const bracketStack: number[] = [];
  const parenStack: number[] = [];

  let i = 0;
  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === "`") {
      i = skipInlineCodeSpan(text, i);
      continue;
    }
    if (text[i] === "[") {
      bracketStack.push(i);
    } else if (text[i] === "]" && bracketStack.length > 0) {
      const openIdx = bracketStack.pop();
      if (openIdx !== undefined) {
        bracketPairs.set(openIdx, i);
      }
    }
    i++;
  }

  // Scan parentheses separately since backticks inside link destinations do not escape parens.
  let j = 0;
  while (j < text.length) {
    if (text[j] === "\\" && j + 1 < text.length) {
      j += 2;
      continue;
    }
    if (text[j] === "(") {
      parenStack.push(j);
    } else if (text[j] === ")" && parenStack.length > 0) {
      const openIdx = parenStack.pop();
      if (openIdx !== undefined) {
        parenPairs.set(openIdx, j);
      }
    }
    j++;
  }

  return { bracketPairs, parenPairs };
}

function trySkipCompletedLinkIndexed(
  text: string,
  start: number,
  index: LinkDelimiterIndex,
): { end: number; closeBracket: number } | null {
  const openBracket = text[start] === "!" && text[start + 1] === "[" ? start + 1 : start;
  const closeBracket = index.bracketPairs.get(openBracket);
  if (closeBracket === undefined || text[closeBracket + 1] !== "(") {
    return null;
  }
  const closeParen = index.parenPairs.get(closeBracket + 1);
  if (closeParen === undefined) {
    return null;
  }
  return { end: closeParen + 1, closeBracket };
}

function findActiveInlineStart(text: string): number {
  const spans = splitLineSpans(text);
  let activeStart = 0;
  let prevWasBlockquote = false;
  let prevWasHeading = false;
  let inList = false;

  for (let idx = 0; idx < spans.length; idx++) {
    const span = spans[idx];
    const line = text.slice(span.start, span.end);
    const isFinalLine = idx === spans.length - 1;

    // A single trailing newline at EOF creates an empty final span that is not a blank line
    if (isFinalLine && /^[ \t]*$/.test(line)) {
      continue;
    }

    if (/^[ \t]*$/.test(line)) {
      activeStart = span.nextStart;
      prevWasBlockquote = false;
      prevWasHeading = false;
      continue;
    }

    if (prevWasHeading) {
      activeStart = span.start;
      prevWasHeading = false;
    }

    if (/^[ ]{0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line)) {
      activeStart = span.nextStart;
      prevWasBlockquote = false;
      inList = false;
      continue;
    }

    const bqMatch = /^([ ]{0,3}(?:>[ \t]?)+)/.exec(line);
    const bqLen = bqMatch ? bqMatch[1].length : 0;
    const inner = bqLen > 0 ? line.slice(bqLen) : line;

    if (bqLen > 0) {
      if (/^[ \t]*$/.test(inner)) {
        activeStart = span.nextStart;
        prevWasBlockquote = true;
        continue;
      }
      if (!prevWasBlockquote) {
        activeStart = span.start + bqLen;
        inList = false;
      }
      prevWasBlockquote = true;
    } else {
      if (prevWasBlockquote) {
        inList = false;
      }
      prevWasBlockquote = false;
    }

    const headingMatch = /^([ ]{0,3}#{1,6}[ \t]+)/.exec(inner);
    if (headingMatch) {
      activeStart = span.start + bqLen + headingMatch[1].length;
      prevWasHeading = true;
      inList = false;
      continue;
    }

    const ulPattern = inList
      ? /^([ ]*[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)/
      : /^([ ]{0,3}[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)/;
    const ulMatch = ulPattern.exec(inner);
    if (ulMatch) {
      activeStart = span.start + bqLen + ulMatch[1].length;
      inList = true;
      continue;
    }

    const olPattern = inList ? /^([ ]*\d{1,9}[.)][ \t]+)/ : /^([ ]{0,3}\d{1,9}[.)][ \t]+)/;
    const olMatch = olPattern.exec(inner);
    if (olMatch) {
      activeStart = span.start + bqLen + olMatch[1].length;
      inList = true;
      continue;
    }

    if (!/^[ \t]/.test(inner)) {
      inList = false;
    }
  }

  return activeStart;
}

function stabilizeInlineCodeSpan(inline: string): string {
  let i = 0;
  while (i < inline.length) {
    if (inline[i] === "\\" && i + 1 < inline.length) {
      i += 2;
      continue;
    }
    if (inline[i] === "`") {
      const openStart = i;
      while (i < inline.length && inline[i] === "`") i++;
      const tickCount = i - openStart;

      let closePos = -1;
      let j = i;
      while (j < inline.length) {
        if (inline[j] === "`") {
          const runStart = j;
          while (j < inline.length && inline[j] === "`") j++;
          if (j - runStart === tickCount) {
            closePos = j;
            break;
          }
        } else {
          j++;
        }
      }

      if (closePos !== -1) {
        i = closePos;
        continue;
      }

      const inner = inline.slice(i);
      if (inner.trim() === "") {
        return inline.slice(0, openStart).replace(/[ \t]+$/, "");
      }
      const pad = inline.endsWith("`") ? " " : "";
      return `${inline}${pad}${"`".repeat(tickCount)}`;
    }
    i++;
  }
  return inline;
}

function stabilizeIncompleteLinks(inline: string): string {
  const stack: { start: number; labelStart: number }[] = [];
  let result = inline;
  let i = 0;

  while (i < inline.length) {
    if (inline[i] === "\\" && i + 1 < inline.length) {
      i += 2;
      continue;
    }
    if (inline[i] === "`") {
      i = skipInlineCodeSpan(inline, i);
      continue;
    }
    if (inline[i] === "!" && inline[i + 1] === "[") {
      stack.push({ start: i, labelStart: i + 2 });
      i += 2;
      continue;
    }
    if (inline[i] === "[") {
      stack.push({ start: i, labelStart: i + 1 });
      i += 1;
      continue;
    }
    if (inline[i] === "]" && stack.length > 0) {
      const opener = stack.pop();
      if (!opener) break;
      const labelEnd = i;
      if (inline[i + 1] === "(") {
        let j = i + 2;
        let parenDepth = 1;
        while (j < inline.length && parenDepth > 0) {
          if (inline[j] === "\\" && j + 1 < inline.length) {
            j += 2;
            continue;
          }
          if (inline[j] === "(") {
            parenDepth++;
          } else if (inline[j] === ")") {
            parenDepth--;
          }
          j++;
        }
        if (parenDepth === 0) {
          i = j;
          continue;
        }
        const label = inline.slice(opener.labelStart, labelEnd);
        const before = inline.slice(0, opener.start);
        result = label.trim() === "" ? before.replace(/[ \t]+$/, "") : before + label;
        break;
      }
      i += 1;
      continue;
    }
    i += 1;
  }

  if (stack.length > 0) {
    let tailEnd = result.length;
    let hasNonWsAfter = false;
    let keepCount = stack.length;

    for (let k = stack.length - 1; k >= 0; k--) {
      const opener = stack[k];
      if (!hasNonWsAfter) {
        const segEnd = k + 1 < keepCount ? stack[k + 1].start : tailEnd;
        for (let p = opener.labelStart; p < segEnd; p++) {
          if (!/\s/.test(result[p])) {
            hasNonWsAfter = true;
            break;
          }
        }
      }

      if (!hasNonWsAfter) {
        let trimEnd = opener.start;
        while (trimEnd > 0 && (result[trimEnd - 1] === " " || result[trimEnd - 1] === "\t")) {
          trimEnd--;
        }
        tailEnd = trimEnd;
        keepCount = k;
      }
    }

    if (keepCount === 0) {
      return result.slice(0, tailEnd);
    }

    const parts: string[] = [];
    let cursor = 0;
    for (let k = 0; k < keepCount; k++) {
      const opener = stack[k];
      if (opener.start > cursor) {
        parts.push(result.slice(cursor, opener.start));
      }
      cursor = opener.labelStart;
    }
    if (tailEnd > cursor) {
      parts.push(result.slice(cursor, tailEnd));
    }
    return parts.join("");
  }

  return result;
}

function isUrlTrailingDelimiterBoundary(ch: string | undefined): boolean {
  return ch === undefined || /[\s.,;:!?)\]]/.test(ch);
}

function stripTrailingDanglingMarkers(input: string): string {
  let end = input.length;
  while (end > 0) {
    let cursor = end;
    while (cursor > 0 && (input[cursor - 1] === " " || input[cursor - 1] === "\t")) {
      cursor--;
    }
    if (cursor === 0) break;

    const ch = input[cursor - 1];
    let markerStart = cursor;
    if (ch === "*" || ch === "_") {
      while (markerStart > 0 && input[markerStart - 1] === ch) {
        markerStart--;
      }
    } else if (ch === "~" && cursor >= 2 && input[cursor - 2] === "~") {
      markerStart = cursor - 2;
    } else {
      break;
    }

    if (isEscapedAt(input, markerStart)) break;

    if (markerStart === 0) {
      end = 0;
      continue;
    }
    if (input[markerStart - 1] === "\n") {
      end = markerStart;
      continue;
    }
    if (input[markerStart - 1] === " " || input[markerStart - 1] === "\t") {
      let wsStart = markerStart;
      while (wsStart > 0 && (input[wsStart - 1] === " " || input[wsStart - 1] === "\t")) {
        wsStart--;
      }
      end = wsStart;
      continue;
    }
    break;
  }
  return end === input.length ? input : input.slice(0, end);
}

function scanAndCloseEmphasis(inline: string): string {
  // Strip bare dangling opening markers at EOF preceded by start or whitespace
  let text = stripTrailingDanglingMarkers(inline);

  const stack: OpenDelimiter[] = [];
  const lastLinkSep = text.lastIndexOf("](");
  const linkIndex = lastLinkSep !== -1 ? buildLinkDelimiterIndex(text) : null;
  let i = 0;
  let danglingPunctMarkerStart: number | null = null;

  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (text[i] === "`") {
      i = skipInlineCodeSpan(text, i);
      continue;
    }
    if (
      linkIndex !== null &&
      i < lastLinkSep &&
      (text[i] === "[" || (text[i] === "!" && text[i + 1] === "["))
    ) {
      const linkMatch = trySkipCompletedLinkIndexed(text, i, linkIndex);
      if (linkMatch !== null) {
        i = linkMatch.end;
        continue;
      }
    }
    if (
      text[i] === "<" &&
      (text.startsWith("<https://", i) ||
        text.startsWith("<http://", i) ||
        text.startsWith("<mailto:", i))
    ) {
      const close = text.indexOf(">", i + 1);
      if (close !== -1) {
        i = close + 1;
        continue;
      }
    }
    if (text[i] === "h" && (text.startsWith("https://", i) || text.startsWith("http://", i))) {
      while (i < text.length && !/[\s<>)]/.test(text[i])) {
        const ch = text[i];
        if (ch === "*" || ch === "_" || ch === "~") {
          let runEnd = i + 1;
          while (
            runEnd < text.length &&
            (text[runEnd] === "*" || text[runEnd] === "_" || text[runEnd] === "~")
          ) {
            runEnd++;
          }
          if (isUrlTrailingDelimiterBoundary(text[runEnd])) {
            break;
          }
          i = runEnd;
          continue;
        }
        i++;
      }
      continue;
    }

    const ch = text[i];
    if (ch === "*" || ch === "_" || ch === "~") {
      const start = i;
      while (i < text.length && text[i] === ch) i++;
      const origLen = i - start;

      const before = start > 0 ? text[start - 1] : undefined;
      const after = i < text.length ? text[i] : undefined;
      const beforeIsWs = isWhitespace(before);
      const afterIsWs = isWhitespace(after);
      const beforeIsPunct = !beforeIsWs && isPunctuation(before);
      const afterIsPunct = !afterIsWs && isPunctuation(after);

      const leftFlanking = !afterIsWs && (!afterIsPunct || beforeIsWs || beforeIsPunct);
      const rightFlanking = !beforeIsWs && (!beforeIsPunct || afterIsWs || afterIsPunct);

      if (ch === "~") {
        // Complete a partial closing '~' at EOF for an already-open '~~'
        if (origLen === 1 && i === text.length && rightFlanking) {
          for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].char === "~" && stack[k].count === 2) {
              stack.splice(k + 1);
              stack[k].count = 1;
              break;
            }
          }
          continue;
        }
        if (origLen !== 2) continue;

        let matched = false;
        if (rightFlanking) {
          for (let k = stack.length - 1; k >= 0; k--) {
            if (stack[k].char === "~") {
              stack.splice(k);
              matched = true;
              break;
            }
          }
        }
        if (!matched && leftFlanking) {
          stack.push({ char: "~", count: 2, origCount: 2, canClose: rightFlanking });
        } else if (
          !matched &&
          !leftFlanking &&
          i === text.length &&
          before !== undefined &&
          /[([{'"\u201c\u2018]/.test(before)
        ) {
          danglingPunctMarkerStart = start;
        }
        continue;
      }

      const canOpen = ch === "*" ? leftFlanking : leftFlanking && (!rightFlanking || beforeIsPunct);
      const canClose =
        ch === "*" ? rightFlanking : rightFlanking && (!leftFlanking || afterIsPunct);

      let remaining = origLen;
      let closedAny = false;

      if (canClose) {
        while (remaining > 0) {
          let matchIdx = -1;
          for (let k = stack.length - 1; k >= 0; k--) {
            const opener = stack[k];
            if (opener.char !== ch) continue;
            const isEofPartialCloser = i === text.length && origLen < opener.count;
            if (
              !isEofPartialCloser &&
              (opener.canClose || canOpen) &&
              (opener.origCount + origLen) % 3 === 0 &&
              (opener.origCount % 3 !== 0 || origLen % 3 !== 0)
            ) {
              continue;
            }
            matchIdx = k;
            break;
          }
          if (matchIdx === -1) break;

          closedAny = true;
          const opener = stack[matchIdx];
          const use = remaining >= 2 && opener.count >= 2 ? 2 : 1;
          opener.count -= use;
          remaining -= use;
          stack.splice(matchIdx + 1);
          if (opener.count === 0) {
            stack.splice(matchIdx, 1);
          }
        }
      }

      if (remaining > 0 && canOpen) {
        stack.push({ char: ch, count: remaining, origCount: origLen, canClose });
      } else if (
        !closedAny &&
        !canOpen &&
        i === text.length &&
        before !== undefined &&
        /[([{'"\u201c\u2018]/.test(before)
      ) {
        danglingPunctMarkerStart = start;
      }
      continue;
    }

    i++;
  }

  if (danglingPunctMarkerStart !== null) {
    text = text.slice(0, danglingPunctMarkerStart);
  }

  if (stack.length === 0) {
    return text;
  }

  let closing = "";
  for (let k = stack.length - 1; k >= 0; k--) {
    closing += stack[k].char.repeat(stack[k].count);
  }

  // Insert closing emphasis before trailing whitespace so CommonMark right-flanking holds
  const trailingWsMatch = /(\s+)$/.exec(text);
  const trailingWs = trailingWsMatch ? trailingWsMatch[1] : "";
  const body = trailingWs ? text.slice(0, -trailingWs.length) : text;

  // Drop an incomplete trailing escape backslash so it cannot escape the appended closing delimiter
  if (body.length > 0 && isEscapedAt(body, body.length)) {
    const unescapedBody = body.slice(0, -1);
    return `${scanAndCloseEmphasis(unescapedBody)}${trailingWs}`;
  }

  return `${body}${closing}${trailingWs}`;
}

/**
 * Stabilize an in-progress streaming Markdown string so partial fenced code blocks,
 * inline code spans, links, and emphasis delimiters render cleanly mid-stream without
 * flashing raw Markdown punctuation.
 */
export function stabilizeStreamingMarkdown(content: string): string {
  if (!content) return content;

  const spans = splitLineSpans(content);
  let openFence: OpenFence | null = null;
  let afterLastClosedFence = 0;

  for (let idx = 0; idx < spans.length; idx++) {
    const span = spans[idx];
    const line = content.slice(span.start, span.end);

    if (!openFence) {
      const openMatch = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (openMatch) {
        const fence = openMatch[1];
        const fenceChar = fence[0] as "`" | "~";
        const info = openMatch[2];
        if (fenceChar === "~" || !info.includes("`")) {
          openFence = { char: fenceChar, len: fence.length, openLineIdx: idx };
        }
      }
    } else {
      const closeMatch = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closeMatch) {
        const fence = closeMatch[1];
        if (fence[0] === openFence.char && fence.length >= openFence.len) {
          openFence = null;
          afterLastClosedFence = span.nextStart;
        }
      }
    }
  }

  if (openFence) {
    const lastSpan = spans[spans.length - 1];
    if (spans.length - 1 > openFence.openLineIdx) {
      const lastLine = content.slice(lastSpan.start, lastSpan.end);
      const partialCloseMatch = /^[ ]{0,3}(`+|~+)$/.exec(lastLine);
      if (
        partialCloseMatch &&
        partialCloseMatch[1][0] === openFence.char &&
        partialCloseMatch[1].length < openFence.len
      ) {
        return content + openFence.char.repeat(openFence.len - partialCloseMatch[1].length);
      }
    }

    const closingFence = openFence.char.repeat(openFence.len);
    return content.endsWith("\n") ? `${content}${closingFence}` : `${content}\n${closingFence}`;
  }

  const tail = content.slice(afterLastClosedFence);
  if (!tail) return content;

  const activeOffset = findActiveInlineStart(tail);
  const prefix = content.slice(0, afterLastClosedFence + activeOffset);
  let inline = tail.slice(activeOffset);

  inline = stabilizeInlineCodeSpan(inline);
  inline = stabilizeIncompleteLinks(inline);
  inline = scanAndCloseEmphasis(inline);

  return prefix + inline;
}

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Allow only `http:`, `https:`, and `mailto:` links in rendered Markdown.
 * Returns normalized `parsed.href`, or `null` for empty, control-char, relative,
 * schemeful-relative, or unsafe protocol URLs (e.g. `javascript:`, `vbscript:`, `data:`).
 */
export function getSafeHref(href: string | undefined): string | null {
  if (!href || hasAsciiControlChars(href)) return null;
  const trimmed = href.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      if (!/^https?:\/\/[^/]/i.test(trimmed) || !parsed.hostname) {
        return null;
      }
    } else if (parsed.protocol === "mailto:" && !parsed.pathname) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

const TABLE_SEPARATOR_ROW_PATTERN =
  /^(?:\|[ \t]*:?-{2,}:?(?:[ \t]*\|[ \t]*:?-{2,}:?)*|:?-{2,}:?(?:[ \t]*\|[ \t]*:?-{2,}:?)+)(?:[ \t]*\|)?$/;

const MAX_LINK_STRIP_DEPTH = 32;

export function stripMarkdownLinks(text: string, depth = 0): string {
  if (depth >= MAX_LINK_STRIP_DEPTH) {
    return text;
  }

  const lastLinkSep = text.lastIndexOf("](");
  if (lastLinkSep === -1) {
    return text;
  }

  const linkIndex = buildLinkDelimiterIndex(text);
  let result = "";
  let i = 0;

  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      result += text.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (text[i] === "`") {
      const end = skipInlineCodeSpan(text, i);
      result += text.slice(i, end);
      i = end;
      continue;
    }
    const isImage = text[i] === "!" && text[i + 1] === "[";
    if (i < lastLinkSep && (isImage || text[i] === "[")) {
      const linkMatch = trySkipCompletedLinkIndexed(text, i, linkIndex);
      if (linkMatch !== null) {
        const labelStart = isImage ? i + 2 : i + 1;
        const label = text.slice(labelStart, linkMatch.closeBracket);
        result += stripMarkdownLinks(label, depth + 1);
        i = linkMatch.end;
        continue;
      }
    }
    result += text[i];
    i += 1;
  }

  return result;
}

function isHorizontalWhitespace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t";
}

function cleanTableRow(line: string): string {
  if (!line.includes("|")) return line;

  let start = 0;
  let end = line.length;
  while (start < end && isHorizontalWhitespace(line[start])) start++;
  while (end > start && isHorizontalWhitespace(line[end - 1])) end--;

  if (TABLE_SEPARATOR_ROW_PATTERN.test(line.slice(start, end))) return "";

  const isTableLine = line[start] === "|" || /[ \t]\|[ \t]/.test(line);
  if (!isTableLine) return line;

  if (line[start] === "|") {
    start++;
    while (start < end && isHorizontalWhitespace(line[start])) start++;
  }

  if (end > start && line[end - 1] === "|" && !isEscapedAt(line, end - 1)) {
    end--;
    while (end > start && isHorizontalWhitespace(line[end - 1])) end--;
  }

  const trimmed = line.slice(start, end);
  const cells: string[] = [];
  let current = "";

  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (trimmed[i] === "|") {
      const cell = current.trim();
      if (cell) cells.push(cell);
      current = "";
      continue;
    }
    current += trimmed[i];
  }

  const lastCell = current.trim();
  if (lastCell) cells.push(lastCell);
  return cells.join(" · ");
}

/**
 * Convert a Markdown note body into a clean multi-line plain-text excerpt for
 * CSS line-clamping without mid-character horizontal slicing.
 */
export function formatNoteExcerpt(markdown: string): string {
  const withoutFencesAndTables = markdown
    .replace(/\r\n/g, "\n")
    .replace(/^[ ]{0,3}(?:`{3,}|~{3,})[^\n]*$/gm, "")
    .split("\n")
    .map(cleanTableRow)
    .join("\n");

  return stripMarkdownLinks(withoutFencesAndTables)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^\s*[-*+]\s+\[([ xX])\]\s+/gm, (_, checked: string) =>
      checked.toLowerCase() === "x" ? "✓ " : "○ ",
    )
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, "$1")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
