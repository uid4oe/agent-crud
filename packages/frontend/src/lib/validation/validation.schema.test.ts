import { describe, expect, it } from "vitest";
import { z } from "zod";
import { goalFormSchema, milestoneFormSchema, noteFormSchema, taskFormSchema } from "./index";

describe("validation schemas", () => {
  it("enables Zod jitless mode so strict CSP never triggers Function() eval probes", () => {
    expect(z.config().jitless).toBe(true);
  });
  describe("taskFormSchema", () => {
    it("validates and trims a valid task form payload including AI-length fields", () => {
      const parsed = taskFormSchema.parse({
        title: "  Ship v2 release  ",
        description: "x".repeat(2500),
        status: "in_progress",
        priority: "high",
        dueDate: "2026-05-01",
        tags: "release, ops",
      });
      expect(parsed.title).toBe("Ship v2 release");
      expect(parsed.status).toBe("in_progress");
      expect(parsed.priority).toBe("high");
    });

    it("enforces backend-aligned limits for empty title, oversized fields, tags, and invalid enums", () => {
      expect(
        taskFormSchema.safeParse({
          title: "   ",
          description: "",
          status: "pending",
          priority: "normal",
          tags: "",
        }).success,
      ).toBe(false);

      expect(
        taskFormSchema.safeParse({
          title: "a".repeat(501),
          description: "",
          status: "pending",
          priority: "normal",
          tags: "",
        }).success,
      ).toBe(false);

      expect(
        taskFormSchema.safeParse({
          title: "Valid",
          description: "x".repeat(10_001),
          status: "pending",
          priority: "normal",
          tags: "",
        }).success,
      ).toBe(false);

      expect(
        taskFormSchema.safeParse({
          title: "Valid",
          description: "",
          status: "pending",
          priority: "normal",
          tags: Array.from({ length: 51 }, (_, i) => `t${i}`).join(","),
        }).success,
      ).toBe(false);

      expect(
        taskFormSchema.safeParse({
          title: "Valid",
          description: "",
          status: "pending",
          priority: "normal",
          tags: "a".repeat(101),
        }).success,
      ).toBe(false);

      expect(
        taskFormSchema.safeParse({
          title: "Valid",
          description: "",
          status: "archived",
          priority: "urgent",
          tags: "",
        }).success,
      ).toBe(false);

      const fiveDigitYear = taskFormSchema.safeParse({
        title: "Valid",
        description: "",
        status: "pending",
        priority: "normal",
        dueDate: "20265-05-01",
        tags: "",
      });
      expect(fiveDigitYear.success).toBe(false);
      if (!fiveDigitYear.success) {
        expect(fiveDigitYear.error.issues[0]?.message).toBe("Please enter a valid date");
      }

      const impossibleDate = taskFormSchema.safeParse({
        title: "Valid",
        description: "",
        status: "pending",
        priority: "normal",
        dueDate: "2026-02-30",
        tags: "",
      });
      expect(impossibleDate.success).toBe(false);
      if (!impossibleDate.success) {
        expect(impossibleDate.error.issues[0]?.message).toBe("Please enter a valid date");
      }

      expect(
        taskFormSchema.safeParse({
          title: "Valid",
          description: "",
          status: "pending",
          priority: "normal",
          dueDate: "",
          tags: "",
        }).success,
      ).toBe(true);
    });
  });

  describe("noteFormSchema", () => {
    it("validates a valid note form payload and enforces backend-aligned boundary limits", () => {
      const parsed = noteFormSchema.parse({
        title: "  API Guidelines ",
        content: "x".repeat(25_000),
        category: "reference",
        tags: "api, docs",
      });
      expect(parsed.title).toBe("API Guidelines");
      expect(parsed.category).toBe("reference");

      expect(
        noteFormSchema.safeParse({
          title: "",
          content: "Body",
          category: "general",
          tags: "",
        }).success,
      ).toBe(false);

      expect(
        noteFormSchema.safeParse({
          title: "Note",
          content: "x".repeat(100_001),
          category: "general",
          tags: "",
        }).success,
      ).toBe(false);

      expect(
        noteFormSchema.safeParse({
          title: "Note",
          content: "Body",
          category: "invalid-cat",
          tags: "a".repeat(101),
        }).success,
      ).toBe(false);
    });
  });

  describe("goalFormSchema & milestoneFormSchema", () => {
    it("validates goals with milestones and trims milestone titles", () => {
      const parsed = goalFormSchema.parse({
        title: "  Run a half marathon ",
        description: "Train consistently",
        status: "active",
        category: "fitness",
        targetDate: "2026-10-01",
        milestones: [
          {
            id: "44444444-4444-4444-8444-444444444101",
            title: "  Run 5K  ",
            completed: true,
          },
          {
            title: "Run 10K",
          },
        ],
      });

      expect(parsed.title).toBe("Run a half marathon");
      expect(parsed.milestones[0].title).toBe("Run 5K");
      expect(parsed.milestones[1].title).toBe("Run 10K");
    });

    it("accepts non-UUID milestone IDs and rejects blank/oversized milestones, invalid target dates, and invalid goal enums", () => {
      expect(milestoneFormSchema.safeParse({ id: "m1", title: "Step 1" }).success).toBe(true);
      expect(milestoneFormSchema.safeParse({ id: "", title: "Step 1" }).success).toBe(false);
      expect(milestoneFormSchema.safeParse({ id: "   ", title: "Step 1" }).success).toBe(false);
      expect(milestoneFormSchema.safeParse({ title: "   " }).success).toBe(false);
      expect(milestoneFormSchema.safeParse({ title: "m".repeat(501) }).success).toBe(false);

      const fiveDigitTarget = goalFormSchema.safeParse({
        title: "Goal",
        description: "",
        status: "active",
        category: "fitness",
        targetDate: "20265-05-01",
        milestones: [],
      });
      expect(fiveDigitTarget.success).toBe(false);
      if (!fiveDigitTarget.success) {
        expect(fiveDigitTarget.error.issues[0]?.message).toBe("Please enter a valid date");
      }

      const impossibleTarget = goalFormSchema.safeParse({
        title: "Goal",
        description: "",
        status: "active",
        category: "fitness",
        targetDate: "2026-02-30",
        milestones: [],
      });
      expect(impossibleTarget.success).toBe(false);
      if (!impossibleTarget.success) {
        expect(impossibleTarget.error.issues[0]?.message).toBe("Please enter a valid date");
      }

      expect(
        goalFormSchema.safeParse({
          title: "Too many milestones",
          description: "",
          status: "active",
          category: "other",
          targetDate: "",
          milestones: Array.from({ length: 101 }, (_, i) => ({ title: `Step ${i}` })),
        }).success,
      ).toBe(false);

      expect(
        goalFormSchema.safeParse({
          title: "Goal",
          description: "x".repeat(10_001),
          status: "paused",
          category: "career",
          targetDate: "",
          milestones: [],
        }).success,
      ).toBe(false);
    });
  });
});
