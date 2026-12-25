import { formatDueDate, isValidIsoDate } from "../../lib/date";
import type { GoalCategory, GoalStatus, NoteCategory, TaskPriority, TaskStatus } from "../../types";
import { localCalendarDateOffset } from "../seed-data";
import type { CompoundCreationMatch, ConversationContext, EntityDomain } from "./types";

export const GREETING_PATTERN =
  /^\s*(?:hi|hello|hey|yo|good\s+(?:morning|afternoon|evening)|howdy|what\s+can\s+you\s+do|help|who\s+are\s+you|menu|commands?)\b[?!.\s]*$/i;

export const TAG_DIRECTORY_PATTERN =
  /\b(?:list|show|get|what)\s+(?:all\s+)?(?:my\s+)?tags?\b|\bwhat\s+tags\s+do\s+i\s+have\b/i;

const TAG_TOKEN_GROUP = "([\\p{L}\\p{N}_-]+(?:\\.[\\p{L}\\p{N}_-]+)*)";

function buildEntityTagFilterPatterns(entity: "task" | "note"): readonly RegExp[] {
  const noun = `${entity}s?`;
  return [
    new RegExp(
      `\\b${noun}\\s+(?:tagged(?:\\s+with)?|with\\s+tag)\\s+["'\u201c\u2018]?${TAG_TOKEN_GROUP}["'\u201d\u2019]?`,
      "iu",
    ),
    new RegExp(`\\b(?:show|list|find)\\s+(?:my\\s+)?#${TAG_TOKEN_GROUP}\\s+${noun}\\b`, "iu"),
    new RegExp(`\\b${noun}\\s+#${TAG_TOKEN_GROUP}\\b`, "iu"),
  ];
}

const ENTITY_TAG_FILTER_PATTERNS: Record<"task" | "note", readonly RegExp[]> = {
  task: buildEntityTagFilterPatterns("task"),
  note: buildEntityTagFilterPatterns("note"),
};

export function extractEntityTagFilter(prompt: string, entity: "task" | "note"): string | null {
  for (const pattern of ENTITY_TAG_FILTER_PATTERNS[entity]) {
    const match = pattern.exec(prompt);
    if (match?.[1]) {
      return match[1].trim().toLowerCase();
    }
  }
  return null;
}

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const DOMAIN_WORD_GROUP = "(?:task|tasks|todo|to-do|note|notes|goal|goals)";

function normalizeDomainToken(token: string): EntityDomain {
  const lower = token.toLowerCase();
  if (lower.startsWith("note")) return "note";
  if (lower.startsWith("goal")) return "goal";
  return "task";
}

const QUOTED_STRING_PATTERN =
  /"([^"]+)"|\u201c([^\u201d]+)\u201d|(?<![\p{L}\p{N}])'((?:[^']|(?<=[\p{L}\p{N}])'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\u2018((?:[^\u2019]|(?<=[\p{L}\p{N}])\u2019(?=[\p{L}\p{N}]))+)\u2019(?![\p{L}\p{N}])/gu;

/**
 * Extract straight or curly double/single-quoted strings while supporting inner
 * apostrophes (e.g. `'Sarah's notes'`) and avoiding standalone contractions.
 */
export function extractQuotedStrings(text: string): string[] {
  const results: string[] = [];
  for (const match of text.matchAll(QUOTED_STRING_PATTERN)) {
    const captured = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").trim();
    if (captured) results.push(captured);
  }
  return results;
}

/**
 * Replace quoted substrings with spaces so keywords inside a quoted title
 * (e.g. `'Complete tax return'`) do not trigger implicit status/priority parsing.
 */
export function stripQuotedStrings(text: string): string {
  return text.replace(QUOTED_STRING_PATTERN, " ");
}

export interface NegationStripResult {
  cleaned: string;
  hadNegation: boolean;
  negatedDomains: EntityDomain[];
  isStandaloneNegation: boolean;
}

const NEGATION_LEAD_IN =
  "(?:(?:wait|actually|never\\s*mind|nevermind|hold\\s+on|hang\\s+on|stop|no|nope|sorry|oops|uh|um|please)[,!.;:\u2014\u2013\\-\\s]+)*";

const STANDALONE_NEGATION_PATTERN = new RegExp(
  `^\\s*${NEGATION_LEAD_IN}(?:do\\s+not|don['\u2019]t|dont|never|no\\s+need\\s+to)\\s+(?:create|make|add|save|set|log|put|track|start|delete|remove|trash|update|edit|mark|complete|finish|change|rename|move|reschedule|abandon|toggle|touch)\\b`,
  "i",
);

const NEGATED_DESTRUCTIVE_VERB_PATTERN =
  /\b(?:do\s+not|don['\u2019]t|dont|never|no\s+need\s+to)\s+(?:delete|remove|trash|mark|abandon|complete|finish|check\s+off|toggle)\b/i;

export function hasNegatedDestructiveVerb(text: string): boolean {
  return NEGATED_DESTRUCTIVE_VERB_PATTERN.test(stripQuotedStrings(text));
}

/**
 * Strip negated domain clauses across leading, inline, and trailing forms:
 * - "Don't create a task, just make a note about X"
 * - "Don't create a task — make a note about X"
 * - "No task, just a note: X"
 * - "Instead of a task, make a note about X"
 * - "Make a note rather than a task about X"
 * Also detects standalone negations ("Don't create a task", "Wait, don't delete that")
 * that have no affirmative alternative clause.
 */
export function stripNegatedClause(prompt: string): NegationStripResult {
  const negatedDomains = new Set<EntityDomain>();
  let cleaned = prompt.trim();
  let hadNegation = false;

  // 1. Leading verb negation: "Don't create a task, just make a note..." / "Wait, don't create a task — make a note..."
  const leadingVerbNegation = new RegExp(
    `^\\s*${NEGATION_LEAD_IN}(?:do\\s+not|don['\u2019]t|dont|never|not)\\s+(?:create|make|add|save|set|log|put|track|start)\\s+(?:a|an|this|that|it|any)?\\s*(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\b[^,;.\u2014\u2013\\-!?]*(?:[,;.!?]\\s*|\\s*[\u2014\u2013\\-]+\\s*|\\s+(?:but|instead|just)\\s+)`,
    "i",
  );
  const leadingVerbMatch = leadingVerbNegation.exec(cleaned);
  if (leadingVerbMatch) {
    const remainder = cleaned.slice(leadingVerbMatch[0].length).trim();
    if (remainder.length > 0) {
      negatedDomains.add(normalizeDomainToken(leadingVerbMatch[1]));
      cleaned = remainder;
      hadNegation = true;
    }
  }

  // 2. Leading shorthand negation: "No task, just a note: ..." / "Not a task — make a note..."
  if (!hadNegation) {
    const leadingShorthand = new RegExp(
      `^\\s*(?:no|not\\s+(?:a|an))\\s+(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\b[^,;.\u2014\u2013\\-!?]*(?:[,;.!?]\\s*|\\s*[\u2014\u2013\\-]+\\s*|\\s+(?:but|instead|just)\\s+)`,
      "i",
    );
    const shorthandMatch = leadingShorthand.exec(cleaned);
    if (shorthandMatch) {
      const remainder = cleaned.slice(shorthandMatch[0].length).trim();
      if (remainder.length > 0) {
        negatedDomains.add(normalizeDomainToken(shorthandMatch[1]));
        cleaned = remainder;
        hadNegation = true;
      }
    }
  }

  // 3. Leading "Instead of a task, make a note..."
  if (!hadNegation) {
    const leadingInsteadOf = new RegExp(
      `^\\s*instead\\s+of\\s+(?:creating\\s+|making\\s+|adding\\s+|saving\\s+|setting\\s+|tracking\\s+)?(?:a|an)?\\s*(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\b[^,;.\u2014\u2013\\-!?]*(?:[,;.!?]\\s*|\\s*[\u2014\u2013\\-]+\\s*|\\s+)`,
      "i",
    );
    const insteadMatch = leadingInsteadOf.exec(cleaned);
    if (insteadMatch) {
      const remainder = cleaned.slice(insteadMatch[0].length).trim();
      if (remainder.length > 0) {
        negatedDomains.add(normalizeDomainToken(insteadMatch[1]));
        cleaned = remainder;
        hadNegation = true;
      }
    }
  }

  // 4. Inline or trailing "rather than a task" / "instead of a task"
  const inlineComparative = new RegExp(
    `,?\\s+(?:rather\\s+than|instead\\s+of)\\s+(?:creating\\s+|making\\s+|adding\\s+|saving\\s+|setting\\s+|tracking\\s+)?(?:a|an)?\\s*(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\b,?`,
    "gi",
  );
  let compMatch = inlineComparative.exec(cleaned);
  while (compMatch) {
    negatedDomains.add(normalizeDomainToken(compMatch[1]));
    hadNegation = true;
    compMatch = inlineComparative.exec(cleaned);
  }
  if (hadNegation) {
    cleaned = cleaned
      .replace(inlineComparative, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  // 5. Inline ", not a task," or trailing ", not a task" / "don't make it a task"
  const inlineNotDomain = new RegExp(
    `,\\s*not\\s+(?:a|an)\\s+(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\b,`,
    "gi",
  );
  let midNot = inlineNotDomain.exec(cleaned);
  while (midNot) {
    negatedDomains.add(normalizeDomainToken(midNot[1]));
    hadNegation = true;
    midNot = inlineNotDomain.exec(cleaned);
  }
  cleaned = cleaned
    .replace(inlineNotDomain, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  const trailingNegation = new RegExp(
    `,?\\s+(?:and\\s+)?(?:not|don['\u2019]t\\s+make\\s+(?:it|this))\\s+(?:a|an)\\s+(?:new\\s+)?(${DOMAIN_WORD_GROUP})\\.?$`,
    "i",
  );
  const trailingMatch = trailingNegation.exec(cleaned);
  if (trailingMatch) {
    negatedDomains.add(normalizeDomainToken(trailingMatch[1]));
    cleaned = cleaned.replace(trailingNegation, "").trim();
    hadNegation = true;
  }

  const isStandaloneNegation = !hadNegation && STANDALONE_NEGATION_PATTERN.test(cleaned);

  return {
    cleaned,
    hadNegation: hadNegation || isStandaloneNegation,
    negatedDomains: [...negatedDomains],
    isStandaloneNegation,
  };
}

export function extractPriority(text: string): TaskPriority | undefined {
  if (
    /\b(?:high[\s-]priority|priority\s+(?:to\s+)?high|urgent|critical|p1)\b/i.test(text) ||
    /\bpriority\b[^.!?\n]{0,80}\bto\s+high\b/i.test(text)
  ) {
    return "high";
  }
  if (
    /\b(?:low[\s-]priority|priority\s+(?:to\s+)?low|minor|p3)\b/i.test(text) ||
    /\bpriority\b[^.!?\n]{0,80}\bto\s+low\b/i.test(text)
  ) {
    return "low";
  }
  if (
    /\b(?:normal[\s-]priority|medium[\s-]priority|priority\s+(?:to\s+)?(?:normal|medium)|p2)\b/i.test(
      text,
    ) ||
    /\bpriority\b[^.!?\n]{0,80}\bto\s+(?:normal|medium)\b/i.test(text)
  ) {
    return "normal";
  }
  return undefined;
}

export function extractTaskStatus(text: string): TaskStatus | undefined {
  if (/\b(?:in[\s_-]progress|working\s+on|started|ongoing)\b/i.test(text)) {
    return "in_progress";
  }
  if (
    /\b(?:completed?|done|finished|complete)\b/i.test(text) ||
    /\bcheck\s+(?:it|that|this)\s+off\b|\bcheck\s+off\b/i.test(text)
  ) {
    return "completed";
  }
  if (/\b(?:pending|to[\s-]?do|not\s+started|reopen)\b/i.test(text)) {
    return "pending";
  }
  return undefined;
}

/**
 * Extract an explicit status directive from an unquoted task-creation prompt so
 * phrases like "complete tax return" default to `"pending"` rather than `"completed"`.
 */
export function extractExplicitCreateTaskStatus(unquotedText: string): TaskStatus | undefined {
  if (
    /\b(?:with\s+status|status\s*(?:=|:|to|as)?|as|already)\s+in[\s_-]progress\b/i.test(
      unquotedText,
    ) ||
    /\b(?:create|add|make|new)\s+(?:a|an)\s+(?:(?:\w+[\s-])*)?in[\s_-]progress\s+(?:task|to-?do)\b/i.test(
      unquotedText,
    )
  ) {
    return "in_progress";
  }
  if (
    /\b(?:with\s+status|status\s*(?:=|:|to|as)?|as|already)\s+(?:completed|done)\b/i.test(
      unquotedText,
    ) ||
    /\b(?:create|add|make|new)\s+(?:a|an)\s+(?:(?:\w+[\s-])*)?completed\s+(?:task|to-?do)\b/i.test(
      unquotedText,
    )
  ) {
    return "completed";
  }
  if (
    /\b(?:with\s+status|status\s*(?:=|:|to|as)?|as)\s+pending\b/i.test(unquotedText) ||
    /\b(?:create|add|make|new)\s+(?:a|an)\s+(?:(?:\w+[\s-])*)?pending\s+(?:task|to-?do)\b/i.test(
      unquotedText,
    )
  ) {
    return "pending";
  }
  return undefined;
}

export function extractGoalStatus(text: string): GoalStatus | undefined {
  if (/\b(?:abandoned|abandon|dropped|paused|cancel(?:led|ed)?)\b/i.test(text)) {
    return "abandoned";
  }
  if (/\b(?:completed?|achieved|done|finished)\b/i.test(text)) {
    return "completed";
  }
  if (/\b(?:active|reactivate|reopen|ongoing)\b/i.test(text)) {
    return "active";
  }
  return undefined;
}

export function extractNoteCategory(text: string): NoteCategory | undefined {
  if (/\bmeeting\b/i.test(text)) return "meeting";
  if (/\b(?:reference|cheat\s*sheet|cheatsheet|guide|snippets?|docs?)\b/i.test(text))
    return "reference";
  if (/\bideas?\b/i.test(text)) return "idea";
  if (/\b(?:personal|packing|reflection|journal|diary|books?)\b/i.test(text)) return "personal";
  if (/\bgeneral\b/i.test(text)) return "general";
  return undefined;
}

export function extractGoalCategory(text: string): GoalCategory {
  if (
    /\b(?:fitness|run|running|marathon|pushups?|workout|gym|exercise|swim|cycling|weight|strength|5k|10k|21k)\b/i.test(
      text,
    )
  ) {
    return "fitness";
  }
  if (
    /\b(?:nutrition|diet|cook|cooking|recipes?|meal|eat|eating|water|hydrat\w*|protein|calories)\b/i.test(
      text,
    )
  ) {
    return "nutrition";
  }
  if (/\b(?:mindfulness|meditat\w*|journal|yoga|breath\w*|calm|stress|gratitude)\b/i.test(text)) {
    return "mindfulness";
  }
  if (/\b(?:sleep|bedtime|wake|rest|insomnia|nap)\b/i.test(text)) {
    return "sleep";
  }
  return "other";
}

const MAX_RELATIVE_OFFSET_DAYS = 3650;

function safeOffsetDate(now: Date, offsetDays: number): string | null {
  if (!Number.isFinite(offsetDays) || Math.abs(offsetDays) > MAX_RELATIVE_OFFSET_DAYS) {
    return null;
  }
  const candidate = localCalendarDateOffset(now, offsetDays);
  return isValidIsoDate(candidate) ? candidate : null;
}

export function extractNaturalDate(text: string, now: Date = new Date()): string | null {
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) {
    return isValidIsoDate(isoMatch[1]) ? `${isoMatch[1]}T00:00:00.000Z` : null;
  }

  if (/\byesterday\b/i.test(text)) {
    return localCalendarDateOffset(now, -1);
  }
  if (
    /\b(?:today|tonight|before\s+noon|by\s+noon|by\s+eod|end\s+of\s+(?:the\s+)?day)\b/i.test(text)
  ) {
    return localCalendarDateOffset(now, 0);
  }
  if (/\btomorrow\b/i.test(text)) {
    return localCalendarDateOffset(now, 1);
  }

  const inDaysMatch = /\bin\s+(\d+)\s+days?\b/i.exec(text);
  if (inDaysMatch) {
    return safeOffsetDate(now, Number(inDaysMatch[1]));
  }

  const inWeeksMatch = /\bin\s+(\d+)\s+weeks?\b/i.exec(text);
  if (inWeeksMatch) {
    return safeOffsetDate(now, Number(inWeeksMatch[1]) * 7);
  }

  const inMonthsMatch = /\bin\s+(\d+)\s+months?\b/i.exec(text);
  if (inMonthsMatch) {
    return safeOffsetDate(now, Number(inMonthsMatch[1]) * 30);
  }

  if (/\bnext\s+week\b/i.test(text)) {
    return localCalendarDateOffset(now, 7);
  }
  if (/\bnext\s+month\b/i.test(text)) {
    return localCalendarDateOffset(now, 30);
  }

  const weekdayMatch =
    /\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(text);
  if (weekdayMatch) {
    const isNext = Boolean(weekdayMatch[1]);
    const targetDay = WEEKDAYS.indexOf(weekdayMatch[2].toLowerCase() as (typeof WEEKDAYS)[number]);
    const currentDay = now.getDay();
    let delta = (targetDay - currentDay + 7) % 7;
    if (delta === 0) {
      delta = 7;
    } else if (isNext && delta < 4) {
      delta += 7;
    }
    return localCalendarDateOffset(now, delta);
  }

  if (/\b(?:this\s+week|end\s+of\s+(?:the\s+)?week)\b/i.test(text)) {
    const daysToFriday = (5 - now.getDay() + 7) % 7;
    return localCalendarDateOffset(now, daysToFriday);
  }

  if (/\b(?:this\s+year|end\s+of\s+(?:the\s+)?year)\b/i.test(text)) {
    return `${now.getFullYear()}-12-31T00:00:00.000Z`;
  }

  return null;
}

function parseTagListClause(clause: string, target: Set<string>): void {
  const cleaned = clause
    .replace(
      /\s+(?:to\s+(?:it|that|this)|due|in\s+the|with\s+content|with\s+milestones|and\s+move|and\s+set).*$/i,
      "",
    )
    .trim();

  const quoted = extractQuotedStrings(cleaned);
  if (quoted.length > 0) {
    for (const q of quoted) {
      for (const piece of q.split(",")) {
        const clean = piece.trim().toLowerCase();
        if (clean) target.add(clean);
      }
    }
    return;
  }

  for (const piece of cleaned.split(/,|\band\b/i)) {
    const clean = piece
      .replace(
        /^["'\u201c\u201d\u2018\u2019\s\u2014\u2013-]+|["'\u201c\u201d\u2018\u2019\s\u2014\u2013-]+$/g,
        "",
      )
      .replace(/^(?:as|with)\s+/i, "")
      .trim()
      .toLowerCase();
    if (clean && clean.length <= 24) {
      target.add(clean);
    }
  }
}

// Pairwise-disjoint first-character alternatives prevent exponential backtracking on repeated quotes
const TAG_CLAUSE_UNIT =
  "(?:\"[^\"\\n]*(?:\"|(?=\\n|$))|\u201c[^\u201d\\n]*(?:\u201d|(?=\\n|$))|'[^'\\n]*(?:'|(?=\\n|$))|\u2018[^\u2019\\n]*(?:\u2019|(?=\\n|$))|\\.(?=[\\p{L}\\p{N}])|[^\"\u201c'\u2018\\n.;!?])";

const TAG_CLAUSE_PATTERN = new RegExp(
  `(?:with\\s+tags?|all\\s+tagged|tagged(?:\\s+with)?)\\s+(${TAG_CLAUSE_UNIT}+)`,
  "iu",
);

const TAG_PRONOUN_PATTERN = new RegExp(
  `\\btag\\s+(?:it|that|this)\\s+(?:with\\s+|as\\s+)?(${TAG_CLAUSE_UNIT}+)`,
  "iu",
);

const ADD_TAGS_PATTERN = new RegExp(
  `\\badd\\s+tags?\\s+(${TAG_CLAUSE_UNIT}+?)(?:\\s+to\\s+(?:it|that|this|the\\s+\\w+|"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019)|$)`,
  "iu",
);

const STRIP_TAG_CLAUSE_PATTERN = new RegExp(
  `\\b(?:with\\s+tags?|all\\s+tagged|tagged(?:\\s+with)?)\\s+${TAG_CLAUSE_UNIT}+`,
  "giu",
);

const STRIP_ADD_TAGS_PATTERN = new RegExp(
  `\\badd\\s+tags?\\s+${TAG_CLAUSE_UNIT}+?(?=\\s+to\\s+|$)`,
  "giu",
);

const STRIP_TAG_PRONOUN_PATTERN = new RegExp(
  `\\btag\\s+(it|that|this)\\s+(?:with\\s+|as\\s+)?${TAG_CLAUSE_UNIT}+`,
  "giu",
);

export function stripTagClauses(text: string): string {
  return text
    .replace(STRIP_TAG_CLAUSE_PATTERN, " ")
    .replace(STRIP_ADD_TAGS_PATTERN, " ")
    .replace(STRIP_TAG_PRONOUN_PATTERN, "tag $1");
}

export function extractTags(text: string): string[] {
  const tags = new Set<string>();

  // Hashtags (#travel, #work-q1, #malmö, #v2.3)
  for (const match of text.matchAll(/(?:^|\s)#([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)/gu)) {
    tags.add(match[1].toLowerCase());
  }

  // "with tags 'a' and 'b'" / 'all tagged "sweden"' / 'tagged "v2.3", "deploy"'
  const tagClauseMatch = TAG_CLAUSE_PATTERN.exec(text);
  if (tagClauseMatch) {
    parseTagListClause(tagClauseMatch[1], tags);
  }

  // Follow-up phrasing: "tag it urgent" / "tag it with backend and api"
  const tagPronounMatch = TAG_PRONOUN_PATTERN.exec(text);
  if (tagPronounMatch) {
    parseTagListClause(tagPronounMatch[1], tags);
  }

  // Follow-up phrasing: "add tag 'release' to it" / 'add tags "v2.3" and "deploy" to "Task"'
  const addTagsMatch = ADD_TAGS_PATTERN.exec(text);
  if (addTagsMatch) {
    parseTagListClause(addTagsMatch[1], tags);
  }

  return [...tags];
}

export interface DescriptionUpdateMatch {
  isDescriptionRequest: boolean;
  value: string | null;
}

export function extractDescriptionUpdate(prompt: string): DescriptionUpdateMatch {
  const setPatterns = [
    /\b(?:set|change|update|edit)\s+(?:its|the)?\s*description(?:\s+(?:of|for|on)\s+(?:(?:the\s+)?(?:(?:task|goal)\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019)|it|that|this|the\s+\w+|[^\n!?]+?))?\s*(?:to\s+|:\s*)(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n!?]+))/i,
    /\b(?:set|change|update|edit)\s+(?:its|the)?\s*description\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019)/i,
    /\b(?:set|change|update|edit)\s+(?:the\s+)?(?:(?:task|goal)\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019|[^\n!?]+?)(?:['\u2019]s)?\s+description\s*(?:to\s+|:\s*)(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n!?]+))/i,
    /\b(?:add|append)\s+(?:a\s+)?description\s*(?::\s*|\s+of\s+|\s+saying\s+|\s+)(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019)(?:\s+to\s+(?:it|that|this|.+))?/i,
    /\b(?:add|append)\s+(?:a\s+)?description\s*:\s*([^\n!?]+?)(?:\s+to\s+(?:it|that|this))?[.!?]*$/i,
  ];

  for (const pattern of setPatterns) {
    const match = pattern.exec(prompt);
    if (match) {
      const value = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "")
        .trim()
        .replace(/[.!?]+$/, "")
        .trim();
      if (value) {
        return { isDescriptionRequest: true, value };
      }
    }
  }

  const bareRequest =
    /\b(?:add|append|set|update|edit|change)\s+(?:a\s+|its\s+|the\s+)?description(?:\s+(?:to|of|for|on)\s+(?:(?:the\s+)?(?:(?:task|goal)\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019)|it|that|this|the\s+\w+))?\s*[.!?]*$/i.test(
      prompt,
    ) ||
    /\b(?:set|change|update|edit)\s+(?:the\s+)?(?:(?:task|goal)\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019|[^\n!?]+?)(?:['\u2019]s)?\s+description\s*[.!?]*$/i.test(
      prompt,
    );
  if (bareRequest) {
    return { isDescriptionRequest: true, value: null };
  }

  return { isDescriptionRequest: false, value: null };
}

export function isPronounFollowUpAdd(prompt: string): boolean {
  return /\b(?:add|append)\s+.+?\s+to\s+(?:it|that|this)\b|\b(?:set|update|change|edit)\s+its\s+\w+\b/i.test(
    prompt,
  );
}

export function extractRenameTarget(prompt: string): string | null {
  const patterns = [
    /\brename\s+(?:(?:the\s+)?(?:(?:task|note|goal)\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019)|it|that|this|the\s+(?:task|note|goal)|[^\n!?]+?)\s+to\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n!?]+))/i,
    /\bchange\s+(?:its|the)\s+(?:title|name)\s+to\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n!?]+))/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(prompt);
    if (match) {
      const raw = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "")
        .trim()
        .replace(/[.!?]+$/, "")
        .trim();
      if (raw) return raw;
    }
  }

  return null;
}

/**
 * Extract milestones from phrases like:
 * - "with milestones: a, b, c"
 * - "with milestones for 10, 20, 30, 40, and 50 pushups"
 */
export function extractMilestones(text: string): string[] {
  // Pattern 1: "with milestones for 10, 20, 30, 40, and 50 pushups"
  const numericListMatch =
    /milestones?\s+for\s+((?:\d+(?:\s*,\s*|\s*,?\s*and\s+))+\d+)\s+([\p{L}][\p{L}\s-]{1,25})/iu.exec(
      text,
    );
  if (numericListMatch) {
    const unit = numericListMatch[2].replace(/[.!?]+$/, "").trim();
    const nums = numericListMatch[1].match(/\d+/g) ?? [];
    if (nums.length > 0) {
      return nums.map((n) => `${n} ${unit}`);
    }
  }

  // Pattern 2: "with milestones: a, b, c" or "milestones: a, b, and c"
  const colonMatch =
    /(?:with\s+)?milestones?\s*(?::|of|including|like|such\s+as)\s*([^\n.!?]+)/i.exec(text);
  if (colonMatch) {
    const raw = colonMatch[1]
      .replace(/\s+(?:by|due|target\s+date|in\s+the\s+\w+\s+category).*$/i, "")
      .trim();

    const parts = raw
      .split(/,|;|\band\b/i)
      .map((item) =>
        item
          .replace(/^["'\u201c\u201d\u2018\u2019\s-]+|["'\u201c\u201d\u2018\u2019\s-]+$/g, "")
          .trim(),
      )
      .filter((item) => item.length > 0);

    if (parts.length > 0) {
      return parts;
    }
  }

  return [];
}

/**
 * Parse ordinal index from follow-up phrases ("first milestone" -> 0, "2nd" -> 1, "last" -> -1).
 */
export function extractOrdinalIndex(text: string): number | null {
  if (/\b(?:first|1st)\b/i.test(text)) return 0;
  if (/\b(?:second|2nd)\b/i.test(text)) return 1;
  if (/\b(?:third|3rd)\b/i.test(text)) return 2;
  if (/\b(?:fourth|4th)\b/i.test(text)) return 3;
  if (/\b(?:fifth|5th)\b/i.test(text)) return 4;
  if (/\blast\b/i.test(text)) return -1;
  const numMatch = /\bmilestone\s+#?(\d+)\b/i.exec(text);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    return idx >= 0 ? idx : null;
  }
  return null;
}

export function isTaskOverdue(
  dueDate: string | null,
  status: TaskStatus,
  now = new Date(),
): boolean {
  if (!dueDate || status === "completed") return false;
  return formatDueDate(dueDate, now).isOverdue;
}

export function formatShortDueDate(dueDate: string | null, now = new Date()): string {
  if (!dueDate) return "no due date";
  const info = formatDueDate(dueDate, now);
  return info.text;
}

/**
 * Remove domain metadata suffixes (due date, priority, tags, category, milestones)
 * to extract a clean title from an unquoted natural-language prompt without
 * truncating legitimate topical phrases like "write docs about auth".
 */
export function cleanExtractedTitle(raw: string, options: { stripDates?: boolean } = {}): string {
  const stripDates = options.stripDates ?? true;
  let cleaned = raw.replace(/\s+(?:with\s+tags?|all\s+tagged|tagged\s+with|tagged)\b.*$/i, "");

  if (stripDates) {
    cleaned = cleaned
      .replace(
        /\s+(?:due|by|before|on)\s+(?:today|tomorrow|yesterday|tonight|noon|eod|end\s+of\s+(?:the\s+)?(?:day|week|year)|this\s+(?:week|year|month|quarter|evening|afternoon|morning)|next\s+(?:week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|in\s+\d+\s+(?:days?|weeks?|months?)|(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b.*$/i,
        "",
      )
      .replace(/\s+(?:due|by|before|on)\s+(\d{4}-\d{2}-\d{2})\b.*$/i, (full, isoDate: string) =>
        isValidIsoDate(isoDate) ? "" : full,
      )
      .replace(
        /\s+(?:today|tomorrow|tonight|this\s+week|this\s+year|next\s+(?:week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|in\s+\d+\s+(?:days?|weeks?|months?)|before\s+noon|by\s+eod)\s*$/i,
        "",
      );
  }

  return cleaned
    .replace(/\s+with\s+(?:high|normal|medium|low)\s+priority\b.*$/i, "")
    .replace(
      /\s+in\s+the\s+(?:general|idea|reference|meeting|personal|fitness|nutrition|mindfulness|sleep|other)\s+category\b.*$/i,
      "",
    )
    .replace(/\s+with\s+milestones?\b.*$/i, "")
    .replace(/\s+with\s+content\b.*$/i, "")
    .replace(/\s+#[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*/gu, "")
    .replace(/^["'\u201c\u201d\u2018\u2019\s:,-]+|["'\u201c\u201d\u2018\u2019\s.!?,:-]+$/g, "")
    .trim();
}

export function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Expand topic terms for natural semantic search across the demo workspace
 * (e.g., "sweden" also matches "swedish", "stockholm", "gamla stan").
 */
export function expandSearchTerms(topic: string): string[] {
  const base = topic.trim().toLowerCase();
  if (!base) return [];
  const terms = new Set<string>([base]);

  if (base.includes("swed") || base.includes("stockholm")) {
    terms.add("sweden");
    terms.add("swedish");
    terms.add("stockholm");
    terms.add("gamla stan");
  }
  if (base.includes("engineer")) {
    terms.add("engineering");
    terms.add("api");
    terms.add("auth");
    terms.add("devops");
  }
  if (base.includes("fit") || base.includes("marathon") || base.includes("run")) {
    terms.add("fitness");
    terms.add("marathon");
    terms.add("run");
  }

  // Stem simple plural
  if (base.length > 4 && base.endsWith("s")) {
    terms.add(base.slice(0, -1));
  }

  return [...terms];
}

export function matchesAnyTerm(fields: Array<string | null | undefined>, terms: string[]): boolean {
  const haystack = fields
    .filter((f): f is string => Boolean(f))
    .join(" ")
    .toLowerCase();
  return terms.some((term) => haystack.includes(term));
}

export function hasPronounReference(prompt: string): boolean {
  return /\b(?:it|its|the\s+last\s+one)\b|\b(?:that|this)\b(?!\s+(?:week|year|month|quarter|day|morning|afternoon|evening|night|are|is|was|were|have|has))\b/i.test(
    prompt,
  );
}

const MATCH_STOPWORDS = new Set([
  "mark",
  "complete",
  "completed",
  "finish",
  "finished",
  "done",
  "update",
  "edit",
  "rename",
  "delete",
  "remove",
  "trash",
  "move",
  "reschedule",
  "check",
  "off",
  "set",
  "change",
  "make",
  "add",
  "append",
  "tag",
  "tags",
  "tagged",
  "task",
  "tasks",
  "note",
  "notes",
  "goal",
  "goals",
  "milestone",
  "milestones",
  "the",
  "this",
  "that",
  "with",
  "from",
  "into",
  "about",
  "status",
  "priority",
  "high",
  "normal",
  "medium",
  "low",
  "pending",
  "progress",
  "active",
  "abandoned",
  "reopen",
  "category",
  "due",
  "date",
  "today",
  "tomorrow",
  "content",
  "title",
  "name",
  "please",
]);

function extractMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !MATCH_STOPWORDS.has(tok));
}

const EXPLICIT_PRONOUN_TARGET_PATTERN =
  /\b(?:mark|make|set|change|update|edit|delete|remove|trash|rename|move|reschedule|tag|complete|finish|abandon|reopen|check|toggle)\s+(?:it|that|this|its|the\s+last\s+one)\b|\b(?:to|on|for)\s+(?:it|that|this)\b/i;

/**
 * Resolve an entity by quoted title, unquoted fuzzy/substring title match, or
 * active conversation context (restricted to pronoun follow-ups when no title matched).
 */
export function findBestEntityMatch<T extends { id: string; title: string }>(
  items: T[],
  prompt: string,
  quotedTitle: string | null,
  context: ConversationContext,
  entityType: EntityDomain,
): T | null {
  const unquotedPrompt = stripQuotedStrings(prompt);

  // When the user explicitly targets the active entity by pronoun ("rename it to X", "add Y to it")
  // without quoting a target title, bind directly to the active context entity.
  if (
    !quotedTitle &&
    EXPLICIT_PRONOUN_TARGET_PATTERN.test(unquotedPrompt) &&
    context.lastEntityType === entityType &&
    context.lastEntityId
  ) {
    const byId = items.find((item) => item.id === context.lastEntityId);
    if (byId) return byId;
  }

  if (quotedTitle) {
    const q = quotedTitle.toLowerCase();
    const exact = items.find((item) => item.title.toLowerCase() === q);
    if (exact) return exact;
    const partial = items.find((item) => item.title.toLowerCase().includes(q));
    if (partial) return partial;
    const reverse = items.find((item) => q.includes(item.title.toLowerCase()));
    if (reverse) return reverse;
    return null;
  }

  // Unquoted direct title substring match (prefer longest matching title, ignoring quoted payloads)
  const lowerUnquotedPrompt = unquotedPrompt.toLowerCase();
  let bestDirect: T | null = null;
  for (const item of items) {
    const candidateTitle = item.title.trim().toLowerCase();
    if (candidateTitle.length >= 3 && lowerUnquotedPrompt.includes(candidateTitle)) {
      if (!bestDirect || candidateTitle.length > bestDirect.title.length) {
        bestDirect = item;
      }
    }
  }
  if (bestDirect) return bestDirect;

  // Token-overlap fuzzy match when no quoted or exact substring match succeeded
  const promptTokens = new Set(extractMatchTokens(unquotedPrompt));
  if (promptTokens.size > 0) {
    let bestFuzzy: { item: T; score: number; overlap: number } | null = null;
    for (const item of items) {
      const titleTokens = extractMatchTokens(item.title);
      if (titleTokens.length === 0) continue;
      let overlap = 0;
      for (const tok of titleTokens) {
        if (promptTokens.has(tok)) overlap++;
      }
      const ratio = overlap / titleTokens.length;
      const meetsThreshold =
        (overlap >= 2 && ratio >= 0.6) ||
        (titleTokens.length === 1 && overlap === 1 && titleTokens[0].length >= 5);
      if (
        meetsThreshold &&
        (!bestFuzzy ||
          ratio > bestFuzzy.score ||
          (ratio === bestFuzzy.score && overlap > bestFuzzy.overlap))
      ) {
        bestFuzzy = { item, score: ratio, overlap };
      }
    }
    if (bestFuzzy) return bestFuzzy.item;
  }

  // Only fall back to active context entity for unquoted pronoun references when no quoted title was supplied
  if (
    !quotedTitle &&
    hasPronounReference(unquotedPrompt) &&
    context.lastEntityType === entityType &&
    context.lastEntityId
  ) {
    const byId = items.find((item) => item.id === context.lastEntityId);
    if (byId) return byId;
  }

  return null;
}

const DOMAIN_MODIFIER_GROUP =
  "(?:(?:high|normal|medium|low)[\\s-]priority|urgent|general|idea|reference|meeting|personal|fitness|nutrition|mindfulness|sleep)";

const COMPOUND_CREATION_PATTERN = new RegExp(
  `\\b(?:create|add|make|save|set|start|track)\\s+(?:a|an)\\s+(?:(${DOMAIN_MODIFIER_GROUP})\\s+)?(task|to-?do|note|goal)\\b(.*?)\\s+and\\s+(?:also\\s+)?(?:(?:create|save|make|add|set|start|track)\\s+)?(?:a|an)\\s+(?:(${DOMAIN_MODIFIER_GROUP})\\s+)?(task|to-?do|note|goal)\\b(.*)$`,
  "id",
);

function isUnicodeWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[\p{L}\p{N}]/u.test(ch));
}

function hasBalancedQuotes(text: string): boolean {
  let inStraightDouble = false;
  let curlyDoubleDepth = 0;
  let inStraightSingle = false;
  let curlySingleDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inStraightDouble) {
      if (ch === '"') inStraightDouble = false;
      continue;
    }
    if (curlyDoubleDepth > 0) {
      if (ch === "\u201c") curlyDoubleDepth++;
      else if (ch === "\u201d") curlyDoubleDepth--;
      continue;
    }
    if (inStraightSingle) {
      if (ch === "'" && !(isUnicodeWordChar(text[i - 1]) && isUnicodeWordChar(text[i + 1]))) {
        inStraightSingle = false;
      }
      continue;
    }
    if (curlySingleDepth > 0) {
      if (ch === "\u2018") curlySingleDepth++;
      else if (
        ch === "\u2019" &&
        !(isUnicodeWordChar(text[i - 1]) && isUnicodeWordChar(text[i + 1]))
      ) {
        curlySingleDepth--;
      }
      continue;
    }

    if (ch === '"') {
      inStraightDouble = true;
    } else if (ch === "\u201c") {
      curlyDoubleDepth = 1;
    } else if (ch === "'" && !(isUnicodeWordChar(text[i - 1]) && isUnicodeWordChar(text[i + 1]))) {
      inStraightSingle = true;
    } else if (ch === "\u2018") {
      curlySingleDepth = 1;
    }
  }

  return !inStraightDouble && curlyDoubleDepth === 0 && !inStraightSingle && curlySingleDepth === 0;
}

/**
 * Parse compound multi-domain creation prompts across all 6 domain pairs:
 * task+note, note+task, task+goal, goal+task, note+goal, goal+note.
 */
export function parseCompoundCreation(prompt: string): CompoundCreationMatch | null {
  const match = COMPOUND_CREATION_PATTERN.exec(prompt);
  if (!match) return null;

  const primaryDomain = normalizeDomainToken(match[2]);
  const secondaryDomain = normalizeDomainToken(match[5]);
  if (primaryDomain === secondaryDomain) return null;

  // Avoid splitting on an "and" inside a quoted title (double, single, or curly quotes)
  const beforeConnectorEnd = match.indices?.[3]?.[1] ?? match.index + match[0].length;
  const beforeConnector = prompt.slice(0, beforeConnectorEnd);
  if (!hasBalancedQuotes(beforeConnector)) return null;

  const cleanClause = (raw: string) => raw.replace(/^[\s.,!?;:-]+|[\s.,!?;:-]+$/g, "").trim();

  return {
    primaryDomain,
    secondaryDomain,
    primaryModifier: (match[1] ?? "").trim(),
    secondaryModifier: (match[4] ?? "").trim(),
    primaryBody: cleanClause(match[3] ?? ""),
    secondaryBody: cleanClause(match[6] ?? ""),
  };
}
