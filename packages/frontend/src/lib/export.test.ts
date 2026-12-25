import { afterEach, describe, expect, it, vi } from "vitest";
import type { Goal, Note, Task } from "../types";
import {
  downloadTextFile,
  fetchAllPages,
  formatGoalMarkdown,
  formatNoteMarkdown,
  formatTaskMarkdown,
  formatWorkspaceJson,
  formatWorkspaceMarkdown,
} from "./export";

const SAMPLE_TASK: Task = {
  id: "task-1",
  title: "Ship Q2\nrelease notes",
  description: "Draft changelog and verify links.",
  status: "in_progress",
  priority: "high",
  dueDate: "2026-04-20T00:00:00.000Z",
  tags: ["launch", "docs"],
  createdAt: "2026-04-10T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_NOTE: Note = {
  id: "note-1",
  title: "API Guidelines",
  content: "## Principles\n\n- Keep handlers thin\n- Validate inputs",
  category: "reference",
  tags: ["api", "engineering"],
  createdAt: "2026-04-10T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_GOAL: Goal = {
  id: "goal-1",
  title: "Run a half marathon",
  description: "Build weekly mileage steadily.",
  status: "active",
  category: "fitness",
  targetDate: "2026-08-15T00:00:00+00:00",
  milestones: [
    {
      id: "m2",
      goalId: "goal-1",
      title: "Run 10K",
      completed: false,
      sortOrder: 1,
      createdAt: "2026-04-02T10:00:00.000Z",
    },
    {
      id: "m1",
      goalId: "goal-1",
      title: "Run 5K",
      completed: true,
      sortOrder: 0,
      createdAt: "2026-04-01T10:00:00.000Z",
    },
  ],
  createdAt: "2026-04-01T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

describe("export formatters", () => {
  it("formats a task as clean Markdown with sanitized heading, metadata, and description", () => {
    const md = formatTaskMarkdown(SAMPLE_TASK);
    expect(md).toContain("# Ship Q2 release notes");
    expect(md).toContain("- **Status:** In Progress");
    expect(md).toContain("- **Priority:** High");
    expect(md).toContain("- **Due Date:** 2026-04-20");
    expect(md).toContain("- **Tags:** #launch, #docs");
    expect(md).toContain("Draft changelog and verify links.");

    const minimal = formatTaskMarkdown({
      ...SAMPLE_TASK,
      description: null,
      dueDate: null,
      tags: [],
    });
    expect(minimal).not.toContain("**Due Date:**");
    expect(minimal).not.toContain("**Tags:**");
  });

  it("formats a note as Markdown preserving body content", () => {
    const md = formatNoteMarkdown(SAMPLE_NOTE);
    expect(md).toContain("# API Guidelines");
    expect(md).toContain("- **Category:** Reference");
    expect(md).toContain("- **Tags:** #api, #engineering");
    expect(md).toContain("## Principles");
    expect(md).toContain("- Keep handlers thin");
  });

  it("formats a goal with sorted milestone checklist and progress summary", () => {
    const md = formatGoalMarkdown(SAMPLE_GOAL);
    expect(md).toContain("# Run a half marathon");
    expect(md).toContain("- **Status:** Active");
    expect(md).toContain("- **Category:** Fitness");
    expect(md).toContain("- **Target Date:** 2026-08-15");
    expect(md).toContain("- **Progress:** 1/2 (50%)");
    expect(md).toContain("## Milestones");

    const idx5k = md.indexOf("- [x] Run 5K");
    const idx10k = md.indexOf("- [ ] Run 10K");
    expect(idx5k).toBeGreaterThan(-1);
    expect(idx10k).toBeGreaterThan(idx5k);

    const noMilestones = formatGoalMarkdown({ ...SAMPLE_GOAL, milestones: [] });
    expect(noMilestones).not.toContain("**Progress:**");
    expect(noMilestones).not.toContain("## Milestones");
  });

  it("formats workspace Markdown with summary counts, nested headings, and empty collection placeholders", () => {
    const populated = formatWorkspaceMarkdown({
      tasks: [SAMPLE_TASK],
      notes: [SAMPLE_NOTE],
      goals: [SAMPLE_GOAL],
    });
    expect(populated).toContain("# Workspace Export");
    expect(populated).toContain("- **Tasks:** 1");
    expect(populated).toContain("- **Notes:** 1");
    expect(populated).toContain("- **Goals:** 1");
    expect(populated).toContain("### Ship Q2 release notes");
    expect(populated).toContain("### API Guidelines");
    expect(populated).toContain("### Run a half marathon");
    expect(populated).toContain("#### Milestones");

    const empty = formatWorkspaceMarkdown({ tasks: [], notes: [], goals: [] });
    expect(empty).toContain("_No tasks._");
    expect(empty).toContain("_No notes._");
    expect(empty).toContain("_No goals._");
  });

  it("formats valid structured workspace JSON", () => {
    const raw = formatWorkspaceJson(
      { tasks: [SAMPLE_TASK], notes: [SAMPLE_NOTE], goals: [SAMPLE_GOAL] },
      "2026-04-15T12:00:00.000Z",
    );
    const parsed = JSON.parse(raw) as {
      version: number;
      exportedAt: string;
      tasks: Task[];
      notes: Note[];
      goals: Goal[];
    };
    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe("2026-04-15T12:00:00.000Z");
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.goals).toHaveLength(1);
    expect(parsed.goals[0].milestones).toHaveLength(2);
  });

  it("paginates through >100 items without truncation and deduplicates across page boundaries", async () => {
    const allItems = Array.from({ length: 235 }, (_, idx) => ({ id: `item-${idx + 1}` }));
    const seenCalls: Array<{ limit: number; offset: number }> = [];

    const result = await fetchAllPages(async ({ limit, offset }) => {
      seenCalls.push({ limit, offset });
      // Simulate an overlapping duplicate across page 1 -> page 2 boundary
      const slice = allItems.slice(offset, offset + limit);
      if (offset === 100 && slice.length > 0) {
        return { data: [allItems[99], ...slice.slice(0, limit - 1)], total: allItems.length };
      }
      return { data: slice, total: allItems.length };
    }, 100);

    expect(seenCalls).toEqual([
      { limit: 100, offset: 0 },
      { limit: 100, offset: 100 },
      { limit: 100, offset: 200 },
    ]);
    expect(result.length).toBeGreaterThanOrEqual(234);
    expect(new Set(result.map((i) => i.id)).size).toBe(result.length);
  });

  it("strips ASCII control characters from inline titles, tags, and milestone headings", () => {
    const dirtyTask: Task = {
      ...SAMPLE_TASK,
      title: "Release\u0000\u0007\tQ2\u001b\u007fnotes",
      tags: ["launch\u0000", "\u0007\u001f", "docs\u007f"],
    };
    const md = formatTaskMarkdown(dirtyTask);
    expect(md).toContain("# Release Q2notes");
    expect(md).toContain("- **Tags:** #launch, #docs");
    expect(md).not.toContain("\u0000");
    expect(md).not.toContain("\u0007");
    expect(md).not.toContain("\u001b");
    expect(md).not.toContain("\u007f");
  });

  it("guards fetchAllPages against invalid pageSize and caps inconsistent pagination with maxPages", async () => {
    await expect(fetchAllPages(async () => ({ data: [], total: 0 }), 0)).rejects.toThrow(
      RangeError,
    );
    await expect(fetchAllPages(async () => ({ data: [], total: 0 }), -5)).rejects.toThrow(
      RangeError,
    );
    await expect(fetchAllPages(async () => ({ data: [], total: 0 }), Number.NaN)).rejects.toThrow(
      RangeError,
    );
    await expect(fetchAllPages(async () => ({ data: [], total: 0 }), 10, 0)).rejects.toThrow(
      RangeError,
    );

    let calls = 0;
    const capped = await fetchAllPages(
      async ({ limit, offset }) => {
        calls += 1;
        return {
          data: Array.from({ length: limit }, (_, idx) => ({ id: `row-${offset + idx}` })),
          total: Number.MAX_SAFE_INTEGER,
        };
      },
      2,
      3,
    );

    expect(calls).toBe(3);
    expect(capped).toHaveLength(6);
  });
});

describe("downloadTextFile", () => {
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    vi.useRealTimers();
    if (originalDocument === undefined) {
      // @ts-expect-error restore undefined document in node test env
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  function setupMockDom(clickImpl: () => void = () => {}) {
    const anchors: Array<{
      href: string;
      download: string;
      style: { display: string };
      removed: boolean;
      click: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    }> = [];
    const appended: unknown[] = [];

    const createElement = vi.fn(() => {
      const anchor = {
        href: "",
        download: "",
        style: { display: "" },
        removed: false,
        click: vi.fn(clickImpl),
        remove: vi.fn(() => {
          anchor.removed = true;
        }),
      };
      anchors.push(anchor);
      return anchor;
    });

    const appendChild = vi.fn((node: unknown) => {
      appended.push(node);
      return node;
    });

    globalThis.document = {
      createElement,
      body: { appendChild },
    } as unknown as Document;

    const createObjectURL = vi.fn(() => "blob:mock-export-url");
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;

    return { anchors, appended, createObjectURL, revokeObjectURL };
  }

  it("sanitizes path traversal, unsafe filename characters, and empty filenames", () => {
    vi.useFakeTimers();
    const { anchors, revokeObjectURL } = setupMockDom();

    downloadTextFile("../../evil?.md", "# hello", "text/markdown");
    downloadTextFile("..\\..\\bad:name*.json", "{}", "application/json");
    downloadTextFile("file\u0000name\u001f.txt", "ok", "text/plain");
    downloadTextFile("../../", "fallback", "text/plain");
    downloadTextFile("...", "fallback", "text/plain");
    downloadTextFile("   ", "fallback", "text/plain");

    expect(anchors.map((a) => a.download)).toEqual([
      "evil-.md",
      "bad-name-.json",
      "file-name-.txt",
      "export.txt",
      "export.txt",
      "export.txt",
    ]);
    expect(anchors.every((a) => a.removed)).toBe(true);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(6);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-export-url");
  });

  it("removes anchor and revokes object URL immediately when anchor.click() throws", () => {
    vi.useFakeTimers();
    const { anchors, revokeObjectURL } = setupMockDom(() => {
      throw new Error("Simulated click failure");
    });

    expect(() => downloadTextFile("workspace.md", "# data", "text/markdown")).toThrow(
      "Simulated click failure",
    );

    expect(anchors).toHaveLength(1);
    expect(anchors[0].removed).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-export-url");

    vi.advanceTimersByTime(2000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
