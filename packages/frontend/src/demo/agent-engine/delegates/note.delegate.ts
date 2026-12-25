import type { NoteCategory } from "../../../types";
import type { DemoStore } from "../../demo-store";
import {
  capitalizeFirst,
  cleanExtractedTitle,
  expandSearchTerms,
  extractEntityTagFilter,
  extractNoteCategory,
  extractQuotedStrings,
  extractRenameTarget,
  extractTags,
  findBestEntityMatch,
  hasNegatedDestructiveVerb,
  matchesAnyTerm,
  stripQuotedStrings,
  stripTagClauses,
  TAG_DIRECTORY_PATTERN,
} from "../parsers";
import { type AgentResponse, type ConversationContext, createToolCall } from "../types";

const LEADING_NOTE_READ_INTENT =
  /^\s*(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:show|list|search|find|what|which)\b/i;

const NOTE_CREATE_MODIFIER =
  "(?:(?:new|quick|short|brief|general|idea|reference|meeting|personal|sprint|daily|weekly)\\s+)*";

const EXPLICIT_NOTE_CREATE_PATTERN = new RegExp(
  `\\b(?:create|save|make|add|new)\\s+(?:(?:a|an)\\s+)?${NOTE_CREATE_MODIFIER}note\\b`,
  "i",
);

const LEADING_ARTICLE_NOTE_PATTERN = new RegExp(
  `^\\s*(?:just\\s+)?(?:a|an)\\s+${NOTE_CREATE_MODIFIER}note\\b`,
  "i",
);

function buildSmartNoteContent(
  prompt: string,
  title: string,
  category: NoteCategory,
  now: Date,
): string {
  const lower = prompt.toLowerCase();

  if (lower.includes("docker")) {
    return [
      "# Containers",
      "docker ps -a                   # List all containers",
      "docker run -d -p 8080:80 nginx # Run detached with port mapping",
      "docker logs -f <container>     # Stream container logs",
      "docker exec -it <id> sh        # Interactive shell",
      "",
      "# Images",
      "docker build -t myapp:latest . # Build image from Dockerfile",
      "docker images                  # List local images",
      "docker image prune -f          # Remove dangling images",
      "",
      "# Volumes & Compose",
      "docker volume ls               # List volumes",
      "docker compose up -d --build   # Rebuild and start services",
      "docker compose down -v         # Stop and remove volumes",
    ].join("\n");
  }

  if (category === "meeting" && (lower.includes("sprint") || lower.includes("attendees"))) {
    const dateLabel = now.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return [
      `Date: ${dateLabel}`,
      "Attendees: Product, Engineering, Design",
      "",
      "Decisions:",
      "- Prioritize streaming chat UX polish and mobile responsiveness",
      "- Keep interactive sandbox data synced with live Kanban boards",
      "",
      "Action Items:",
      "- Finalize auth test coverage before release freeze",
      "- Complete staging smoke test and monitor latency metrics",
      "- Share updated roadmap notes in team channel",
    ].join("\n");
  }

  const aboutMatch = /\babout\s+(.+)$/i.exec(prompt);
  if (aboutMatch?.[1]) {
    return capitalizeFirst(aboutMatch[1].replace(/\s+in\s+the\s+\w+\s+category\.?$/i, "").trim());
  }

  const colonMatch = /\bnote\s*:\s*(.+)$/i.exec(prompt);
  if (colonMatch?.[1]) {
    return capitalizeFirst(colonMatch[1].trim());
  }

  return `Key notes for ${title}.`;
}

function summarizeNoteTitle(body: string): string {
  const cleaned = body.replace(/[.!?]+$/, "").trim();
  if (cleaned.length <= 48) return capitalizeFirst(cleaned);
  return capitalizeFirst(`${cleaned.slice(0, 45).trim()}...`);
}

function parseCreateNoteDetails(
  prompt: string,
  now: Date,
): { title: string; content: string; category: NoteCategory; tags: string[] } {
  const category = extractNoteCategory(prompt) ?? "general";
  const tags = extractTags(prompt);

  // Explicit 'titled "X" with content "Y"'
  const contentMatch =
    /\bwith\s+content\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n]+?)(?:\s+in\s+the\s+\w+\s+category|$))/i.exec(
      prompt,
    );
  const explicitContent = (
    contentMatch?.[1] ??
    contentMatch?.[2] ??
    contentMatch?.[3] ??
    contentMatch?.[4] ??
    contentMatch?.[5]
  )?.trim();

  const titlePrompt = stripTagClauses(prompt).replace(
    /\s+with\s+content\s+(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019|.+)$/i,
    "",
  );
  const titleQuoted = extractQuotedStrings(titlePrompt).filter((q) => q !== explicitContent);

  // "note to self: ..."
  const noteToSelfMatch = /\bnote\s+to\s+self\s*[:\-\u2013\u2014]?\s+(.+)$/i.exec(prompt);
  if (noteToSelfMatch?.[1]) {
    const body = noteToSelfMatch[1].trim();
    return {
      title: summarizeNoteTitle(body),
      content: capitalizeFirst(body),
      category: category === "general" ? "personal" : category,
      tags: tags.length > 0 ? tags : ["note-to-self"],
    };
  }

  // "jot down ..." / "write down ..."
  const jotMatch = /\b(?:jot|write)\s+down\s*[:\-\u2013\u2014]?\s+(.+)$/i.exec(prompt);
  if (jotMatch?.[1]) {
    const body = jotMatch[1].trim();
    return {
      title: summarizeNoteTitle(cleanExtractedTitle(body) || body),
      content: capitalizeFirst(body),
      category: category === "general" ? "personal" : category,
      tags,
    };
  }

  // "remember that ..."
  const rememberMatch = /\bremember\s+that\s+(.+)$/i.exec(prompt);
  if (rememberMatch?.[1]) {
    const body = rememberMatch[1].trim();
    return {
      title: summarizeNoteTitle(cleanExtractedTitle(body) || body),
      content: capitalizeFirst(body),
      category: category === "general" ? "personal" : category,
      tags,
    };
  }

  // Shorthand after negation: "just a note: buy milk"
  const colonNoteMatch = /\bnote\s*:\s*(.+)$/i.exec(prompt);
  if (colonNoteMatch?.[1] && !/\b(?:titled|called|named)\b/i.test(prompt)) {
    const body = colonNoteMatch[1].trim();
    return {
      title: summarizeNoteTitle(cleanExtractedTitle(body) || body),
      content: capitalizeFirst(body),
      category,
      tags,
    };
  }

  let title: string;
  const titleMatch =
    /\b(?:titled|called|named)\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|([^\n]+?)(?:\s+(?:with\s+content|about|in\s+the|tagged)|$))/i.exec(
      prompt,
    );
  if (titleMatch) {
    title = (
      titleMatch[1] ??
      titleMatch[2] ??
      titleMatch[3] ??
      titleMatch[4] ??
      titleMatch[5] ??
      ""
    ).trim();
  } else if (titleQuoted.length > 0) {
    title = titleQuoted[0];
  } else if (category === "meeting" && /\bsprint\s+planning\b/i.test(prompt)) {
    const dateLabel = now.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    title = `Sprint planning — ${dateLabel}`;
  } else {
    const aboutTitle = /\bnote\s+(?:about|on|for)\s+(.+)$/i.exec(titlePrompt);
    title = cleanExtractedTitle(aboutTitle?.[1] ?? titlePrompt.replace(/^.*?\bnote\b\s*/i, ""));
  }

  title = capitalizeFirst(title || "Quick note");
  const content = explicitContent || buildSmartNoteContent(prompt, title, category, now);

  const inferredTags = [...tags];
  if (inferredTags.length === 0) {
    if (title.toLowerCase().includes("docker")) inferredTags.push("docker", "devops");
    else if (title.toLowerCase().includes("sweden")) inferredTags.push("travel", "sweden");
    else if (title.toLowerCase().includes("standup")) inferredTags.push("ai", "slack");
    else if (category === "meeting") inferredTags.push("meeting", "sprint");
  }

  return { title, content, category, tags: inferredTags };
}

function extractNoteAddition(prompt: string): string | null {
  // Explicit "... add/append X to the content / to it / at the end"
  const explicitMatch =
    /\b(?:add|append|include)\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|(.+?))\s+(?:to\s+the\s+content|to\s+(?:it|that|this)|at\s+the\s+end)/i.exec(
      prompt,
    );
  const explicitCandidate = (
    explicitMatch?.[1] ??
    explicitMatch?.[2] ??
    explicitMatch?.[3] ??
    explicitMatch?.[4] ??
    explicitMatch?.[5]
  )?.trim();
  if (explicitCandidate && !/^tags?\b/i.test(explicitCandidate)) {
    return explicitCandidate;
  }

  // Leading form: 'Add "thermal socks" to "Sweden Trip Packing List"' or 'Append foo to Weekly reflection'
  const leadingToTargetMatch =
    /^\s*(?:please\s+)?(?:add|append|include)\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|(.+?))\s+to\s+(?:the\s+)?(?:"[^"]+"|\u201c[^\u201d]+\u201d|'[^']+'|\u2018[^\u2019]+\u2019|\S+)/i.exec(
      prompt,
    );
  const leadingToTargetCandidate = (
    leadingToTargetMatch?.[1] ??
    leadingToTargetMatch?.[2] ??
    leadingToTargetMatch?.[3] ??
    leadingToTargetMatch?.[4] ??
    leadingToTargetMatch?.[5]
  )?.trim();
  if (
    leadingToTargetCandidate &&
    !/^(?:tags?|a\s+note|an?\s+new\s+note|notes?)\b/i.test(leadingToTargetCandidate)
  ) {
    return leadingToTargetCandidate;
  }

  // Natural form: "Update Weekly reflection to add wins" / "Update X — add Y"
  const trailingMatch =
    /\b(?:to\s+add|to\s+append|and\s+add|and\s+append|[\u2014\u2013:-]\s*add)\s+(?:"([^"]+)"|\u201c([^\u201d]+)\u201d|'([^']+)'|\u2018([^\u2019]+)\u2019|(.+?))(?:\s+(?:to\s+the\s+content|to\s+(?:it|that|this)|at\s+the\s+end))?[.!?]*$/i.exec(
      prompt,
    );
  const trailingCandidate = (
    trailingMatch?.[1] ??
    trailingMatch?.[2] ??
    trailingMatch?.[3] ??
    trailingMatch?.[4] ??
    trailingMatch?.[5]
  )?.trim();
  if (trailingCandidate && !/^tags?\b/i.test(trailingCandidate)) {
    return trailingCandidate;
  }

  return null;
}

export function runNoteDelegate(
  prompt: string,
  store: DemoStore,
  context: ConversationContext,
  now: Date = new Date(),
): AgentResponse {
  // 1. Tag directory query ("List all my tags", "What tags do I have?")
  if (TAG_DIRECTORY_PATTERN.test(prompt)) {
    const tags = store.getAllNoteTags();
    if (tags.length === 0) {
      return {
        agent: "NoteAgent",
        markdown: "You don't have any tags on your notes yet.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "get_all_tags",
            agentName: "NoteAgent",
            domain: "note",
            access: "read",
            argsSummary: "all note tags",
            resultSummary: "0 tags",
            durationMs: 14,
          }),
        ],
      };
    }

    const allNotes = store.listNotes({ limit: 100 }).data;
    const tagLines = tags.map((tag) => {
      const count = allNotes.filter((n) =>
        n.tags.some((t) => t.toLowerCase() === tag.toLowerCase()),
      ).length;
      return `- \`${tag}\` (${count} ${count === 1 ? "note" : "notes"})`;
    });

    return {
      agent: "NoteAgent",
      markdown: `You have **${tags.length} unique note tags**:\n\n${tagLines.join("\n")}`,
      cards: [],
      tools: [
        createToolCall({
          toolName: "get_all_tags",
          agentName: "NoteAgent",
          domain: "note",
          access: "read",
          argsSummary: "all note tags",
          resultSummary: `${tags.length} unique tags`,
          durationMs: 15,
        }),
      ],
    };
  }

  const isLeadingRead = LEADING_NOTE_READ_INTENT.test(prompt);
  const isExplicitNoteCreate =
    !isLeadingRead &&
    (EXPLICIT_NOTE_CREATE_PATTERN.test(prompt) ||
      /\b(?:note\s+to\s+self|take\s+a\s+note|jot\s+down|write\s+down|remember\s+that)\b/i.test(
        prompt,
      ) ||
      LEADING_ARTICLE_NOTE_PATTERN.test(prompt));

  if (!isExplicitNoteCreate && hasNegatedDestructiveVerb(prompt)) {
    return {
      agent: "NoteAgent",
      markdown: "Understood — no changes were made to your notes.",
      cards: [],
      tools: [],
    };
  }

  // 2. Note statistics ("How many notes do I have?", "Show note statistics")
  if (
    !isExplicitNoteCreate &&
    /\b(?:stat(?:istic)?s?|how\s+many|count|breakdown|metrics?)\b/i.test(prompt)
  ) {
    const allNotes = store.listNotes({ limit: 100 }).data;
    const allTags = store.getAllNoteTags();
    const counts: Record<NoteCategory, number> = {
      general: 0,
      idea: 0,
      reference: 0,
      meeting: 0,
      personal: 0,
    };
    for (const note of allNotes) {
      counts[note.category]++;
    }
    const categoriesUsed = Object.values(counts).filter((c) => c > 0).length;

    return {
      agent: "NoteAgent",
      markdown: [
        `## Note Statistics (**${allNotes.length} total**)`,
        "",
        `- **Categories:** ${counts.general} general · ${counts.idea} idea · ${counts.reference} reference · ${counts.meeting} meeting · ${counts.personal} personal`,
        `- **Unique tags:** ${allTags.length} (${allTags
          .slice(0, 8)
          .map((t) => `\`${t}\``)
          .join(", ")})`,
      ].join("\n"),
      cards: [],
      tools: [
        createToolCall({
          toolName: "get_note_statistics",
          agentName: "NoteAgent",
          domain: "note",
          access: "read",
          argsSummary: "workspace notes",
          resultSummary: `${allNotes.length} notes across ${categoriesUsed} categories`,
          durationMs: 17,
        }),
      ],
    };
  }

  // 3. Delete note
  if (!isExplicitNoteCreate && /\b(?:delete|remove|trash)\b/i.test(prompt)) {
    const allNotes = store.listNotes({ limit: 100 }).data;
    const quoted = extractQuotedStrings(prompt);
    const target = findBestEntityMatch(allNotes, prompt, quoted[0] ?? null, context, "note");

    if (!target) {
      return {
        agent: "NoteAgent",
        markdown: "I couldn't find a matching note to delete. Try quoting the note title.",
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_notes",
            agentName: "NoteAgent",
            domain: "note",
            access: "read",
            argsSummary: `query="${quoted[0] ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching note found",
            durationMs: 15,
          }),
        ],
      };
    }

    store.deleteNote(target.id);
    return {
      agent: "NoteAgent",
      markdown: `Deleted note **${target.title}**.`,
      cards: [],
      tools: [
        createToolCall({
          toolName: "delete_note",
          agentName: "NoteAgent",
          domain: "note",
          access: "write",
          argsSummary: `id=${target.id.slice(0, 8)} ("${target.title}")`,
          resultSummary: `Deleted "${target.title}"`,
          durationMs: 22,
        }),
      ],
    };
  }

  // 4. Update note (rename, append content, category, tags)
  if (
    !isExplicitNoteCreate &&
    !isLeadingRead &&
    /\b(?:update|edit|append|add\s+.+?\s+to|change|move|rename|tag|add\s+tags?)\b/i.test(prompt)
  ) {
    const allNotes = store.listNotes({ limit: 100 }).data;
    const targetPrompt = stripTagClauses(prompt);
    const quoted = extractQuotedStrings(targetPrompt);
    const unquotedPrompt = stripQuotedStrings(prompt);
    const renameTarget = extractRenameTarget(prompt);
    const addition = extractNoteAddition(prompt);
    const targetQuote = quoted.find((q) => q !== renameTarget && q !== addition) ?? null;
    const target = findBestEntityMatch(allNotes, targetPrompt, targetQuote, context, "note");

    if (target) {
      const nextCategory = extractNoteCategory(unquotedPrompt);
      const shouldUpdateCategory =
        Boolean(nextCategory) &&
        (/\bcategory\b/i.test(unquotedPrompt) ||
          /\b(?:move|change|set|put|reclassify|categorize)\b.+\b(?:to|into|as|in)\b/i.test(
            unquotedPrompt,
          ));
      const nextTags = extractTags(prompt);

      let nextContent = target.content;
      let appendedText: string | null = null;
      if (addition) {
        const separator = target.content.includes("\n") ? "\n- " : ", ";
        nextContent = target.content.trim()
          ? `${target.content.trim()}${separator}${addition}`
          : addition;
        appendedText = addition;
      } else if (
        !renameTarget &&
        nextTags.length === 0 &&
        !shouldUpdateCategory &&
        quoted.length >= 2
      ) {
        const separator = target.content.includes("\n") ? "\n- " : ", ";
        nextContent = target.content.trim()
          ? `${target.content.trim()}${separator}${quoted[1]}`
          : quoted[1];
        appendedText = quoted[1];
      }

      if (!renameTarget && !appendedText && !shouldUpdateCategory && nextTags.length === 0) {
        return {
          agent: "NoteAgent",
          markdown: `What would you like to change on **${target.title}**? You can append text, rename it, change its category, or add tags.`,
          cards: [{ type: "note", data: target }],
          tools: [
            createToolCall({
              toolName: "get_note_by_id",
              agentName: "NoteAgent",
              domain: "note",
              access: "read",
              argsSummary: `note="${target.title}"`,
              resultSummary: "No field change specified",
              durationMs: 14,
            }),
          ],
        };
      }

      const mergedTags =
        nextTags.length > 0 ? [...new Set([...target.tags, ...nextTags])] : undefined;

      const updated = store.updateNote({
        id: target.id,
        ...(renameTarget ? { title: renameTarget } : {}),
        content: nextContent,
        ...(shouldUpdateCategory && nextCategory ? { category: nextCategory } : {}),
        ...(mergedTags ? { tags: mergedTags } : {}),
      });

      const argParts: string[] = [`note="${target.title}"`];
      const changeNotes: string[] = [];
      if (renameTarget) {
        argParts.push(`title="${updated.title}"`);
        changeNotes.push(`title → **${updated.title}**`);
      }
      if (appendedText) {
        argParts.push(`append="${appendedText.slice(0, 40)}"`);
        changeNotes.push(`added **"${appendedText}"**`);
      }
      if (shouldUpdateCategory && nextCategory) {
        argParts.push(`category=${nextCategory}`);
        changeNotes.push(`category → **${nextCategory}**`);
      }
      if (nextTags.length > 0) {
        argParts.push(`tags=[${updated.tags.join(", ")}]`);
        changeNotes.push(`tags added: \`${nextTags.join("`, `")}\``);
      }

      const summary =
        appendedText && changeNotes.length === 1
          ? `Added **${appendedText}** to **${updated.title}**.`
          : `Updated **${updated.title}**${changeNotes.length > 0 ? ` (${changeNotes.join(", ")})` : ""}.`;

      return {
        agent: "NoteAgent",
        markdown: summary,
        cards: [{ type: "note", data: updated }],
        tools: [
          createToolCall({
            toolName: "update_note",
            agentName: "NoteAgent",
            domain: "note",
            access: "write",
            argsSummary: argParts.join(", "),
            resultSummary: `Updated "${updated.title}"`,
            durationMs: 25,
          }),
        ],
      };
    }

    const isExplicitUpdateTarget =
      targetQuote !== null ||
      addition !== null ||
      /^\s*(?:please\s+)?(?:update|edit|append|rename|move|tag)\b/i.test(prompt);
    if (isExplicitUpdateTarget) {
      const missingLabel = targetQuote ? ` matching **"${targetQuote}"**` : " to update";
      return {
        agent: "NoteAgent",
        markdown: `I couldn't find a note${missingLabel}. Check the title or ask me to list your notes.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_notes",
            agentName: "NoteAgent",
            domain: "note",
            access: "read",
            argsSummary: `query="${targetQuote ?? prompt.slice(0, 40)}"`,
            resultSummary: "No matching note found",
            durationMs: 16,
          }),
        ],
      };
    }
  }

  // 5. Create note
  if (
    isExplicitNoteCreate ||
    (!isLeadingRead &&
      (/\b(?:create|save|make|add|new|take\s+a\s+note|note\s+to\s+self|jot\s+down|write\s+down|remember\s+that)\b/i.test(
        prompt,
      ) ||
        /^\s*(?:just\s+)?(?:a|an)\s+(?:\w+\s+)?note\b/i.test(prompt)))
  ) {
    const { title, content, category, tags } = parseCreateNoteDetails(prompt, now);
    const note = store.createNote({ title, content, category, tags });

    return {
      agent: "NoteAgent",
      markdown: `Saved **${note.title}** in ${note.category} notes.`,
      cards: [{ type: "note", data: note }],
      tools: [
        createToolCall({
          toolName: "create_note",
          agentName: "NoteAgent",
          domain: "note",
          access: "write",
          argsSummary: `title="${note.title}", category=${note.category}${note.tags.length > 0 ? `, tags=[${note.tags.join(", ")}]` : ""}`,
          resultSummary: `Saved "${note.title}"`,
          durationMs: 27,
        }),
      ],
    };
  }

  // 6. Tag-filtered notes ("Show notes tagged architecture")
  const tagFilter = extractEntityTagFilter(prompt, "note");
  if (tagFilter) {
    const matches = store.listNotes({ tag: tagFilter, limit: 100 }).data;
    if (matches.length === 0) {
      return {
        agent: "NoteAgent",
        markdown: `No notes found tagged \`${tagFilter}\`.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "list_notes",
            agentName: "NoteAgent",
            domain: "note",
            access: "read",
            argsSummary: `tag="${tagFilter}"`,
            resultSummary: "0 notes",
            durationMs: 16,
          }),
        ],
      };
    }

    const lines = matches.map((n) => `- **${n.title}** — ${n.category}`);

    return {
      agent: "NoteAgent",
      markdown: `Found **${matches.length} ${matches.length === 1 ? "note" : "notes"}** tagged \`${tagFilter}\`:\n\n${lines.join("\n")}`,
      cards: matches.map((data) => ({ type: "note", data })),
      tools: [
        createToolCall({
          toolName: "list_notes",
          agentName: "NoteAgent",
          domain: "note",
          access: "read",
          argsSummary: `tag="${tagFilter}"`,
          resultSummary: `${matches.length} ${matches.length === 1 ? "note" : "notes"}`,
          durationMs: 18,
        }),
      ],
    };
  }

  // 7. Search notes
  const searchMatch =
    /\b(?:search|find)\s+(?:my\s+)?notes?\s+(?:for\s+(?:anything\s+(?:about|related\s+to)\s+)?|about\s+|matching\s+)(.+)$/i.exec(
      prompt,
    );
  if (searchMatch?.[1]) {
    const rawTerm =
      extractQuotedStrings(searchMatch[1])[0] ?? searchMatch[1].replace(/[?!.]+$/, "").trim();
    const terms = expandSearchTerms(rawTerm);
    const matches = store
      .listNotes({ limit: 100 })
      .data.filter((n) => matchesAnyTerm([n.title, n.content, n.category, ...n.tags], terms));

    if (matches.length === 0) {
      return {
        agent: "NoteAgent",
        markdown: `No notes found matching **"${rawTerm}"**.`,
        cards: [],
        tools: [
          createToolCall({
            toolName: "search_notes",
            agentName: "NoteAgent",
            domain: "note",
            access: "read",
            argsSummary: `query="${rawTerm}"`,
            resultSummary: "0 matches",
            durationMs: 18,
          }),
        ],
      };
    }

    const lines = matches.map((n) => {
      const snippet = n.content.split("\n")[0].slice(0, 90);
      return `- **${n.title}** *(${n.category})* — ${snippet}`;
    });

    return {
      agent: "NoteAgent",
      markdown: `Found **${matches.length} ${matches.length === 1 ? "note" : "notes"}** about **"${rawTerm}"**:\n\n${lines.join("\n")}`,
      cards: matches.map((data) => ({ type: "note", data })),
      tools: [
        createToolCall({
          toolName: "search_notes",
          agentName: "NoteAgent",
          domain: "note",
          access: "read",
          argsSummary: `query="${rawTerm}"`,
          resultSummary: `${matches.length} ${matches.length === 1 ? "match" : "matches"}`,
          durationMs: 20,
        }),
      ],
    };
  }

  // 8. List notes (optionally filtered by category — works with show, list, find, what, which, etc.)
  const appliedCategory = extractNoteCategory(prompt);
  const notes = store.listNotes({
    category: appliedCategory,
    limit: 100,
  }).data;

  if (notes.length === 0) {
    return {
      agent: "NoteAgent",
      markdown: appliedCategory
        ? `No notes found in the **${appliedCategory}** category.`
        : "You don't have any notes yet. Ask me to save one anytime!",
      cards: [],
      tools: [
        createToolCall({
          toolName: "list_notes",
          agentName: "NoteAgent",
          domain: "note",
          access: "read",
          argsSummary: appliedCategory ? `category=${appliedCategory}` : "all notes",
          resultSummary: "0 notes",
          durationMs: 15,
        }),
      ],
    };
  }

  const lines = notes.map((n) => `- **${n.title}** — ${n.category}`);
  const categoryLabel = appliedCategory ? `${appliedCategory} ` : "";

  return {
    agent: "NoteAgent",
    markdown: `Here are your **${notes.length} ${categoryLabel}${notes.length === 1 ? "note" : "notes"}**:\n\n${lines.join("\n")}`,
    cards: notes.map((data) => ({ type: "note", data })),
    tools: [
      createToolCall({
        toolName: "list_notes",
        agentName: "NoteAgent",
        domain: "note",
        access: "read",
        argsSummary: appliedCategory ? `category=${appliedCategory}` : "all notes",
        resultSummary: `${notes.length} ${categoryLabel}${notes.length === 1 ? "note" : "notes"}`,
        durationMs: 18,
      }),
    ],
  };
}
