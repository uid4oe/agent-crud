import { describe, expect, it } from "vitest";
import {
  cleanExtractedTitle,
  extractDescriptionUpdate,
  extractExplicitCreateTaskStatus,
  extractMilestones,
  extractNaturalDate,
  extractNoteCategory,
  extractOrdinalIndex,
  extractQuotedStrings,
  extractRenameTarget,
  extractTags,
  hasNegatedDestructiveVerb,
  hasPronounReference,
  parseCompoundCreation,
  stripNegatedClause,
  stripQuotedStrings,
  stripTagClauses,
} from "./parsers";

describe("agent-engine parsers", () => {
  // Wednesday, April 15, 2026
  const fixedNow = new Date(2026, 3, 15, 10, 0, 0);

  describe("extractNaturalDate", () => {
    it("parses ISO dates, relative keywords, weekdays, and horizon keywords", () => {
      expect(extractNaturalDate("due 2026-08-20", fixedNow)).toBe("2026-08-20T00:00:00.000Z");
      expect(extractNaturalDate("due yesterday", fixedNow)).toBe("2026-04-14T00:00:00.000Z");
      expect(extractNaturalDate("review PR today", fixedNow)).toBe("2026-04-15T00:00:00.000Z");
      expect(extractNaturalDate("finish before noon", fixedNow)).toBe("2026-04-15T00:00:00.000Z");
      expect(extractNaturalDate("submit tonight", fixedNow)).toBe("2026-04-15T00:00:00.000Z");
      expect(extractNaturalDate("due tomorrow", fixedNow)).toBe("2026-04-16T00:00:00.000Z");
      expect(extractNaturalDate("in 3 days", fixedNow)).toBe("2026-04-18T00:00:00.000Z");
      expect(extractNaturalDate("in 2 weeks", fixedNow)).toBe("2026-04-29T00:00:00.000Z");
      expect(extractNaturalDate("by Friday", fixedNow)).toBe("2026-04-17T00:00:00.000Z");
      expect(extractNaturalDate("next Friday", fixedNow)).toBe("2026-04-24T00:00:00.000Z");
      expect(extractNaturalDate("before Monday", fixedNow)).toBe("2026-04-20T00:00:00.000Z");
      expect(extractNaturalDate("finish this week", fixedNow)).toBe("2026-04-17T00:00:00.000Z");
      expect(extractNaturalDate("run marathon this year", fixedNow)).toBe(
        "2026-12-31T00:00:00.000Z",
      );
      expect(extractNaturalDate("buy groceries", fixedNow)).toBeNull();
    });

    it("rejects invalid ISO calendar dates and huge relative offsets without throwing", () => {
      expect(extractNaturalDate("due 2026-02-30", fixedNow)).toBeNull();
      expect(extractNaturalDate("due 2026-13-45", fixedNow)).toBeNull();
      expect(extractNaturalDate("in 999999 days", fixedNow)).toBeNull();
      expect(extractNaturalDate("in 1000 weeks", fixedNow)).toBeNull();
      expect(extractNaturalDate("in 200 months", fixedNow)).toBeNull();
      expect(extractNaturalDate("in 3650 days", fixedNow)).not.toBeNull();
    });
  });

  describe("stripNegatedClause", () => {
    it("strips leading, em-dash, shorthand, instead-of, rather-than, and trailing negations", () => {
      const r1 = stripNegatedClause("Don't create a task, just make a note about GraphQL caching");
      expect(r1.hadNegation).toBe(true);
      expect(r1.negatedDomains).toEqual(["task"]);
      expect(r1.cleaned).toBe("just make a note about GraphQL caching");

      const r2 = stripNegatedClause("Don't create a task — make a note about Redis TTLs");
      expect(r2.hadNegation).toBe(true);
      expect(r2.negatedDomains).toEqual(["task"]);
      expect(r2.cleaned).toBe("make a note about Redis TTLs");

      const r3 = stripNegatedClause("Don't create a task – make a note about OAuth");
      expect(r3.hadNegation).toBe(true);
      expect(r3.cleaned).toBe("make a note about OAuth");

      const r4 = stripNegatedClause("No task, just a note: call the dentist");
      expect(r4.hadNegation).toBe(true);
      expect(r4.negatedDomains).toEqual(["task"]);
      expect(r4.cleaned).toBe("just a note: call the dentist");

      const r5 = stripNegatedClause("Instead of a task, make a note about Stockholm");
      expect(r5.hadNegation).toBe(true);
      expect(r5.negatedDomains).toEqual(["task"]);
      expect(r5.cleaned).toBe("make a note about Stockholm");

      const r6 = stripNegatedClause("Make a note rather than a task about Stockholm");
      expect(r6.hadNegation).toBe(true);
      expect(r6.negatedDomains).toEqual(["task"]);
      expect(r6.cleaned).toBe("Make a note about Stockholm");

      const r7 = stripNegatedClause("Create a task instead of a goal for filing taxes");
      expect(r7.hadNegation).toBe(true);
      expect(r7.negatedDomains).toEqual(["goal"]);
      expect(r7.cleaned).toBe("Create a task for filing taxes");

      const r8 = stripNegatedClause("Save a note about design, not a task.");
      expect(r8.hadNegation).toBe(true);
      expect(r8.negatedDomains).toEqual(["task"]);
      expect(r8.cleaned).toBe("Save a note about design");

      const plain = stripNegatedClause("Add a task to buy milk");
      expect(plain).toEqual({
        cleaned: "Add a task to buy milk",
        hadNegation: false,
        negatedDomains: [],
        isStandaloneNegation: false,
      });

      const standalone1 = stripNegatedClause("Don't create a task");
      expect(standalone1.isStandaloneNegation).toBe(true);

      const standalone2 = stripNegatedClause("Don\u2019t delete 'Grocery shopping'");
      expect(standalone2.isStandaloneNegation).toBe(true);

      // Conversational lead-ins before standalone negations
      expect(stripNegatedClause("Wait, don't delete that").isStandaloneNegation).toBe(true);
      expect(stripNegatedClause("Actually, never mind, don't remove it").isStandaloneNegation).toBe(
        true,
      );
      expect(stripNegatedClause("Hold on — do not abandon that").isStandaloneNegation).toBe(true);
      expect(stripNegatedClause("Sorry, don't mark it done").isStandaloneNegation).toBe(true);
      expect(stripNegatedClause("No, never touch that").isStandaloneNegation).toBe(true);

      // Destructive verb negation helper ignores quoted titles
      expect(hasNegatedDestructiveVerb("Wait, don't delete that")).toBe(true);
      expect(hasNegatedDestructiveVerb("Never abandon this goal")).toBe(true);
      expect(hasNegatedDestructiveVerb('Create a task called "Never delete backups"')).toBe(false);
    });
  });

  describe("extractTags", () => {
    it("extracts hashtags, explicit tag clauses, dotted tag tokens, and follow-up tag phrases", () => {
      expect(extractTags("Ship docs #docs #engineering #v2.3")).toEqual([
        "docs",
        "engineering",
        "v2.3",
      ]);
      expect(extractTags('Create a task with tags "travel" and "planning" due tomorrow')).toEqual([
        "travel",
        "planning",
      ]);
      expect(extractTags('Tag "Release" with tags "v2.3" and "deploy"')).toEqual([
        "v2.3",
        "deploy",
      ]);
      expect(extractTags('Add tags "v2.3" and "deploy" to "Release"')).toEqual(["v2.3", "deploy"]);
      expect(extractTags('Create 3 tasks — all tagged "sweden"')).toEqual(["sweden"]);
      expect(extractTags("tag it urgent")).toEqual(["urgent"]);
      expect(extractTags("tag it with backend and api")).toEqual(["backend", "api"]);
      expect(extractTags("add tags 'q1' and 'planning' to it")).toEqual(["q1", "planning"]);

      // stripTagClauses removes tag values while preserving target entity quotes
      expect(
        extractQuotedStrings(
          stripTagClauses('Tag "Grocery shopping" with tags "auth" and "launch"'),
        ),
      ).toEqual(["Grocery shopping"]);
      expect(
        extractQuotedStrings(stripTagClauses('Add tags "auth" and "launch" to "Grocery shopping"')),
      ).toEqual(["Grocery shopping"]);
    });

    it("completes in <50ms without exponential backtracking on repeated quote pairs ending with !", () => {
      const repeatedQuotes = '""'.repeat(50);
      const inputs = [
        `add tags ${repeatedQuotes}!`,
        `with tags ${repeatedQuotes}!`,
        `tag it ${repeatedQuotes}!`,
      ];

      for (const input of inputs) {
        const start = performance.now();
        expect(extractTags(input)).toEqual([]);
        const stripped = stripTagClauses(input);
        const elapsedMs = performance.now() - start;
        expect(elapsedMs).toBeLessThan(50);
        expect(typeof stripped).toBe("string");
      }
    });
  });

  describe("extractMilestones", () => {
    it("extracts colon-separated and numeric progression milestone lists", () => {
      expect(
        extractMilestones(
          "Create a goal with milestones: learn greetings, practice fika, and navigate Stockholm",
        ),
      ).toEqual(["learn greetings", "practice fika", "navigate Stockholm"]);

      expect(
        extractMilestones(
          "Create a fitness goal to 'Do 50 pushups' with milestones for 10, 20, 30, 40, and 50 pushups",
        ),
      ).toEqual(["10 pushups", "20 pushups", "30 pushups", "40 pushups", "50 pushups"]);
    });
  });

  describe("cleanExtractedTitle", () => {
    it("preserves topical 'about' phrases while stripping metadata clauses", () => {
      expect(cleanExtractedTitle("write docs about auth")).toBe("write docs about auth");
      expect(cleanExtractedTitle("write docs about auth due tomorrow with tags 'docs'")).toBe(
        "write docs about auth",
      );
      expect(cleanExtractedTitle("finish the report by Friday")).toBe("finish the report");
      expect(cleanExtractedTitle("call dentist on Monday")).toBe("call dentist");
      expect(cleanExtractedTitle("submit report next Friday")).toBe("submit report");
      expect(cleanExtractedTitle("work on the API")).toBe("work on the API");
      expect(cleanExtractedTitle("review the PR today")).toBe("review the PR");
      expect(cleanExtractedTitle("run a half marathon this year")).toBe("run a half marathon");
      expect(extractDescriptionUpdate("Add a description to it")).toEqual({
        isDescriptionRequest: true,
        value: null,
      });
      expect(extractDescriptionUpdate('Add a description "Direct flights" to it')).toEqual({
        isDescriptionRequest: true,
        value: "Direct flights",
      });
    });
  });

  describe("parseCompoundCreation", () => {
    it("parses all 6 distinct domain pairs and rejects same-domain or quoted 'and'", () => {
      expect(parseCompoundCreation("Create a task AND a note about the Sweden trip")).toMatchObject(
        {
          primaryDomain: "task",
          secondaryDomain: "note",
          primaryBody: "",
          secondaryBody: "about the Sweden trip",
        },
      );

      expect(parseCompoundCreation("Create a note AND a task about the Sweden trip")).toMatchObject(
        {
          primaryDomain: "note",
          secondaryDomain: "task",
        },
      );

      expect(
        parseCompoundCreation("Create a task to buy running shoes and a fitness goal to run 10K"),
      ).toMatchObject({
        primaryDomain: "task",
        secondaryDomain: "goal",
        secondaryModifier: "fitness",
      });

      expect(
        parseCompoundCreation("Create a fitness goal to run 10K and a task to buy running shoes"),
      ).toMatchObject({
        primaryDomain: "goal",
        secondaryDomain: "task",
        primaryModifier: "fitness",
      });

      expect(
        parseCompoundCreation("Save a note about training plans and a goal to run a marathon"),
      ).toMatchObject({
        primaryDomain: "note",
        secondaryDomain: "goal",
      });

      expect(
        parseCompoundCreation(
          'Create a goal to learn Spanish and a note titled "Spanish study resources"',
        ),
      ).toMatchObject({
        primaryDomain: "goal",
        secondaryDomain: "note",
      });

      expect(parseCompoundCreation('Create a task called "A" and a task called "B"')).toBeNull();
      expect(
        parseCompoundCreation('Create a task called "Read a note and write a goal"'),
      ).toBeNull();
      // Single-quoted and curly-quoted 'and' inside titles must not split
      expect(
        parseCompoundCreation("Create a task called 'Read a note and write a goal'"),
      ).toBeNull();
      expect(
        parseCompoundCreation("Create a task called \u201cRead a note and write a goal\u201d"),
      ).toBeNull();
      expect(
        parseCompoundCreation(
          "Create a task called 'Sarah's Malmö plan' and a note about Göteborg",
        ),
      ).toMatchObject({
        primaryDomain: "task",
        secondaryDomain: "note",
      });
    });
  });

  describe("smart quotes, apostrophes, Unicode, and create status guards", () => {
    it("extracts curly quotes and inner apostrophes while ignoring contractions", () => {
      expect(extractQuotedStrings("Create a task called \u201cMalmö itinerary\u201d")).toEqual([
        "Malmö itinerary",
      ]);
      expect(extractQuotedStrings("Save \u2018Sarah\u2019s notes\u2019 now")).toEqual([
        "Sarah\u2019s notes",
      ]);
      expect(extractQuotedStrings("Edit 'Sarah's Göteborg checklist'")).toEqual([
        "Sarah's Göteborg checklist",
      ]);
      expect(extractQuotedStrings("What's today's schedule?")).toEqual([]);
      expect(stripQuotedStrings("Create a task called 'Complete tax return'")).not.toContain(
        "Complete",
      );
      expect(
        extractExplicitCreateTaskStatus("Create a task to complete the tax return"),
      ).toBeUndefined();
      expect(
        extractExplicitCreateTaskStatus("Create a task called   with status in progress"),
      ).toBe("in_progress");
      expect(extractTags("Plan trip #malmö #göteborg")).toEqual(["malmö", "göteborg"]);
    });
  });

  describe("follow-up helpers", () => {
    it("extracts rename targets, ordinals, and pronoun references accurately", () => {
      expect(extractRenameTarget('Rename it to "Audit frontend bundle"')).toBe(
        "Audit frontend bundle",
      );
      expect(extractRenameTarget("Rename it to Ship v2.4")).toBe("Ship v2.4");
      expect(extractOrdinalIndex("mark the first milestone complete")).toBe(0);
      expect(extractOrdinalIndex("toggle the 3rd milestone")).toBe(2);
      expect(extractOrdinalIndex("complete the last milestone")).toBe(-1);
      expect(hasPronounReference("Mark it high priority")).toBe(true);
      expect(hasPronounReference("Delete that")).toBe(true);
      expect(hasPronounReference("I want to run a marathon this year")).toBe(false);
      expect(hasPronounReference("List tasks that are pending")).toBe(false);
      expect(extractNoteCategory("Organize digital notebooks")).toBeUndefined();
      expect(extractNoteCategory("Avoid misguided defaults")).toBeUndefined();
      expect(extractNoteCategory("Docker cheat sheet")).toBe("reference");
      expect(extractNoteCategory("My favorite books")).toBe("personal");
      expect(
        extractDescriptionUpdate('Set the description of "Deploy auth" to "Use PKCE"'),
      ).toEqual({
        isDescriptionRequest: true,
        value: "Use PKCE",
      });
      expect(extractDescriptionUpdate('Set the description of "Deploy auth"')).toEqual({
        isDescriptionRequest: true,
        value: null,
      });
      expect(extractDescriptionUpdate('Update "Run a half marathon" description to "21K"')).toEqual(
        {
          isDescriptionRequest: true,
          value: "21K",
        },
      );
      expect(extractDescriptionUpdate('Set "Deploy auth"\'s description to "Use PKCE"')).toEqual({
        isDescriptionRequest: true,
        value: "Use PKCE",
      });
      expect(extractDescriptionUpdate('Update "Deploy auth" description')).toEqual({
        isDescriptionRequest: true,
        value: null,
      });
      expect(
        extractDescriptionUpdate(
          'Set the description of the task "Book flight to Stockholm" to "Direct SAS flight"',
        ),
      ).toEqual({
        isDescriptionRequest: true,
        value: "Direct SAS flight",
      });
      expect(
        extractDescriptionUpdate(
          'Update the description for the goal "Learn Swedish Basics" to "Focus on speaking"',
        ),
      ).toEqual({
        isDescriptionRequest: true,
        value: "Focus on speaking",
      });
      expect(
        extractRenameTarget('Rename the task "Book flight to Stockholm" to "Book SAS flight"'),
      ).toBe("Book SAS flight");
    });
  });
});
