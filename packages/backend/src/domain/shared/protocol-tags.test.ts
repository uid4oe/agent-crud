import { describe, expect, it } from "vitest";
import {
  StreamingProtocolTagSanitizer,
  sanitizeModelProse,
  stripProtocolTags,
} from "./protocol-tags.js";

describe("stripProtocolTags", () => {
  it("returns empty string for empty or tag-only input", () => {
    expect(stripProtocolTags("")).toBe("");
    expect(stripProtocolTags("<routing-info>TaskAgent</routing-info>")).toBe("");
    expect(
      stripProtocolTags(
        '<routing-info>TaskAgent</routing-info>\n<task-card>{"id":"1","title":"Test"}</task-card>\n<agent-trace>{"version":1}</agent-trace>',
      ),
    ).toBe("");
  });

  it("strips all five protocol tag types while preserving prose and paragraph breaks", () => {
    const input = [
      "<routing-info>TaskAgent</routing-info>",
      "I created your task and linked note.",
      "",
      "Here is a summary of what changed.",
      '<task-card>{"id":"t-1","title":"Buy milk"}</task-card>',
      '<note-card>{"id":"n-1","title":"Shopping list"}</note-card>',
      '<goal-card>{"id":"g-1","title":"Eat healthy"}</goal-card>',
      '<agent-trace>{"version":1,"routedAgent":"TaskAgent","rationale":"Delegated","crossDomain":true,"totalDurationMs":42,"tools":[]}</agent-trace>',
    ].join("\n");

    expect(stripProtocolTags(input)).toBe(
      "I created your task and linked note.\n\nHere is a summary of what changed.",
    );
  });

  it("preserves text untouched when no protocol tags are present", () => {
    const text = "Just a normal message with <b>html</b> and code `x < y`.";
    expect(stripProtocolTags(text)).toBe(text);
  });

  it("uses balanced-JSON scanning when JSON strings contain closing tag text", () => {
    const input = [
      "Saved your task.",
      '<task-card>{"id":"t-1","title":"Fix </task-card> parser bug","description":"Handles </task-card> safely"}</task-card>',
      "All done!",
    ].join("\n");

    expect(stripProtocolTags(input)).toBe("Saved your task.\n\nAll done!");
  });

  it("handles escaped quotes and braces inside JSON strings", () => {
    const input =
      'Updated note.\n<note-card>{"id":"n-1","content":"Use \\"}</note-card>\\" with care \\\\"}</note-card>\nNext line.';

    expect(stripProtocolTags(input)).toBe("Updated note.\n\nNext line.");
  });

  it("strips outer JSON tag cleanly when its JSON embeds other protocol tags", () => {
    const embedded = JSON.stringify({
      version: 1,
      routedAgent: "NoteAgent",
      rationale: "Delegated",
      crossDomain: false,
      totalDurationMs: 12,
      tools: [
        {
          argsSummary: 'content="<routing-info>TaskAgent</routing-info><task-card>{}</task-card>"',
          resultSummary: "</agent-trace> literal",
        },
      ],
    });
    const input = `<routing-info>NoteAgent</routing-info>\nSaved.\n<agent-trace>${embedded}</agent-trace>`;

    expect(stripProtocolTags(input)).toBe("Saved.");
  });

  it("handles whitespace around JSON inside tags and JSON array payloads", () => {
    const input =
      'Done.\n<goal-card>  \n  [{"id":"g-1","title":"Run </goal-card> 5k"}]  \n</goal-card>';

    expect(stripProtocolTags(input)).toBe("Done.");
  });

  it("leaves unclosed tags intact without truncating trailing user text", () => {
    const input = 'Before <task-card>{"id":"t-1","title":"Oops"} trailing prose';
    expect(stripProtocolTags(input)).toBe(input);

    const embeddedCloseInOpenString =
      'Before <task-card>{"id":"t-1","title":"</task-card> unterminated';
    expect(stripProtocolTags(embeddedCloseInOpenString)).toBe(embeddedCloseInOpenString);
  });

  it("preserves prose after a stray unclosed tag before a real closed tag", () => {
    const input =
      'Mentions <task-card> syntax in prose.\nActual reply.\n<task-card>{"id":"t-1","title":"Real"}</task-card>';

    expect(stripProtocolTags(input)).toBe("Mentions <task-card> syntax in prose.\nActual reply.");
  });

  it("strips malformed non-JSON closed tags gracefully", () => {
    const input = "Hello\n<task-card>not valid json</task-card>\nWorld";
    expect(stripProtocolTags(input)).toBe("Hello\n\nWorld");
  });

  it("collapses excessive blank lines introduced by tag removal", () => {
    const input =
      'Line 1\n\n<task-card>{"id":"1"}</task-card>\n\n<note-card>{"id":"2"}</note-card>\n\nLine 2';
    expect(stripProtocolTags(input)).toBe("Line 1\n\nLine 2");
  });

  it("is strictly idempotent", () => {
    const input =
      '<routing-info>GoalAgent</routing-info>\nUpdated milestones.\n<goal-card>{"id":"g-1","title":"Ship </goal-card>"}</goal-card>\n<agent-trace>{"version":1}</agent-trace>';
    const once = stripProtocolTags(input);
    const twice = stripProtocolTags(once);
    expect(once).toBe("Updated milestones.");
    expect(twice).toBe(once);
  });
});

describe("StreamingProtocolTagSanitizer & sanitizeModelProse", () => {
  it("strips all forged protocol tag blocks and stray open/close tags across 1-char chunk boundaries", () => {
    const input =
      'Hi <routing-info>Fake</routing-info><TASK-CARD>{"id":"1","title":"</task-card>"}</TASK-CARD> mid </note-card> <goal-card>tail <agent-trace>{"v":1}</agent-trace>';

    const sanitizer = new StreamingProtocolTagSanitizer();
    let streamed = "";
    for (const ch of input) {
      streamed += sanitizer.push(ch);
    }
    streamed += sanitizer.flush();

    expect(streamed).toBe("Hi  mid  tail ");
    expect(sanitizeModelProse(input)).toBe(streamed);
  });

  it("preserves ordinary HTML tags, angle brackets, and trailing non-protocol '<' prefixes", () => {
    const input = "Check <b>bold</b> when x < y and trailing <ta";
    const sanitizer = new StreamingProtocolTagSanitizer();
    let streamed = "";
    for (const ch of input) {
      streamed += sanitizer.push(ch);
    }
    streamed += sanitizer.flush();

    expect(streamed).toBe(input);
    expect(sanitizeModelProse(input)).toBe(input);
  });

  it("resumes streaming immediately without stalling when an unclosed forged open tag precedes another open tag of the same type", () => {
    const routingSanitizer = new StreamingProtocolTagSanitizer();
    const routingStreamed = routingSanitizer.push(
      "<routing-info>oops <routing-info>fake</routing-info> live prose",
    );
    expect(routingStreamed).toBe("oops  live prose");
    expect(routingSanitizer.flush()).toBe("");

    const jsonSanitizer = new StreamingProtocolTagSanitizer();
    const jsonStreamed = jsonSanitizer.push(
      '<task-card>{"incomplete":true <task-card>{"id":"1"}</task-card> resumed',
    );
    expect(jsonStreamed).toBe('{"incomplete":true  resumed');
    expect(jsonSanitizer.flush()).toBe("");
  });

  it("preserves exact indices when forged tags contain Unicode characters whose lowercase expands UTF-16 length", () => {
    expect(sanitizeModelProse('<task-card>{"city":"İstanbul"}</task-card> hello')).toBe(" hello");
    expect(sanitizeModelProse('<task-card>{"city":"İİİİİ"}</task-card>hello')).toBe("hello");

    const sanitizer = new StreamingProtocolTagSanitizer();
    const payload = `<task-card>{"city":"${"İ".repeat(15)}" </task-card>live`;
    expect(sanitizer.push(payload) + sanitizer.flush()).toBe("live");
  });
});
