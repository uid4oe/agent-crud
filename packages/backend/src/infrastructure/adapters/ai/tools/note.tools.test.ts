import type { FunctionTool, ToolContext } from "@google/adk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Note } from "../../../../domain/note/entities/note.entity.js";
import { NoteService } from "../../../../domain/note/note.service.js";
import type { NoteRepositoryPort } from "../../../../domain/note/ports/note.repository.port.js";
import type { NoteProps } from "../../../../domain/note/types.js";
import { createNoteTools } from "./note.tools.js";

const now = new Date("2026-01-15T12:00:00Z");
const NOTE_ID_1 = "11111111-1111-4111-8111-111111111111";
const MISSING_ID = "99999999-9999-4999-8999-999999999999";

function makeNote(overrides: Partial<NoteProps> = {}): Note {
  return Note.reconstitute({
    id: NOTE_ID_1,
    title: "Meeting Notes",
    content: "Discussed roadmap",
    category: "meeting",
    tags: ["work"],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
}

function mockRepo(): NoteRepositoryPort {
  return {
    findAll: vi.fn(),
    findById: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getAllTags: vi.fn(),
    bulkUpdate: vi.fn(),
    bulkDelete: vi.fn(),
  };
}

interface TestTool {
  name: string;
  raw: FunctionTool;
  execute: (args: Record<string, unknown>) => Promise<string>;
}

function toTestTools(adkTools: FunctionTool[]): TestTool[] {
  return adkTools.map((t) => ({
    name: t.name,
    raw: t,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accessing private execute for testing
    execute: (t as any).execute.bind(t) as TestTool["execute"],
  }));
}

function getTool(tools: TestTool[], name: string): TestTool {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Tool "${name}" not found`);
  return tool;
}

describe("Note AI tools", () => {
  let repo: ReturnType<typeof mockRepo>;
  let service: NoteService;
  let tools: TestTool[];

  beforeEach(() => {
    repo = mockRepo();
    service = new NoteService(repo);
    tools = toTestTools(createNoteTools(service));
  });

  it("creates 8 tools", () => {
    expect(tools).toHaveLength(8);
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_notes");
    expect(names).toContain("get_note_by_id");
    expect(names).toContain("search_notes");
    expect(names).toContain("get_note_statistics");
    expect(names).toContain("create_note");
    expect(names).toContain("update_note");
    expect(names).toContain("delete_note");
    expect(names).toContain("get_all_tags");
  });

  describe("list_notes", () => {
    it("returns all notes as JSON", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeNote()],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_notes").execute({});
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].title).toBe("Meeting Notes");
    });

    it("filters by category and tag together via NoteService.list", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeNote({ category: "idea", tags: ["urgent"] })],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await getTool(tools, "list_notes").execute({
        category: "idea",
        tag: "urgent",
      });
      const parsed = JSON.parse(result);

      expect(repo.findAll).toHaveBeenCalledWith(undefined, {
        category: "idea",
        tag: "urgent",
      });
      expect(parsed[0].category).toBe("idea");
      expect(parsed[0].tags).toContain("urgent");
    });

    it("returns message when no notes found", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_notes").execute({});
      expect(result).toContain("No notes found");
    });

    it("returns category-specific message when filtered and empty", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_notes").execute({ category: "idea" });
      expect(result).toContain("idea");
    });

    it("returns tag-specific message when filtered and empty", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({ data: [], total: 0, limit: 50, offset: 0 });

      const result = await getTool(tools, "list_notes").execute({ tag: "nonexistent" });
      expect(result).toContain("nonexistent");
    });
  });

  describe("get_note_by_id", () => {
    it("returns note JSON when found", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeNote());

      const result = await getTool(tools, "get_note_by_id").execute({ id: NOTE_ID_1 });
      const parsed = JSON.parse(result);

      expect(parsed.id).toBe(NOTE_ID_1);
      expect(parsed.title).toBe("Meeting Notes");
    });

    it("returns not-found message when missing", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "get_note_by_id").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const tool = getTool(tools, "get_note_by_id");
      const result = await tool.execute({ id: "not-a-uuid" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.findById).not.toHaveBeenCalled();

      await expect(
        tool.raw.runAsync({ args: { id: "not-a-uuid" }, toolContext: {} as ToolContext }),
      ).rejects.toThrow(/Expected a valid UUID/);
    });
  });

  describe("search_notes", () => {
    it("returns matching notes", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeNote()]);

      const result = await getTool(tools, "search_notes").execute({ query: "roadmap" });
      const parsed = JSON.parse(result);

      expect(parsed).toHaveLength(1);
      expect(repo.search).toHaveBeenCalledWith("roadmap", undefined);
    });

    it("passes category filter to search", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeNote()]);

      await getTool(tools, "search_notes").execute({ query: "roadmap", category: "meeting" });
      expect(repo.search).toHaveBeenCalledWith("roadmap", "meeting");
    });

    it("returns message when no matches", async () => {
      vi.mocked(repo.search).mockResolvedValue([]);

      const result = await getTool(tools, "search_notes").execute({ query: "xyz" });
      expect(result).toContain('No notes found matching "xyz"');
    });
  });

  describe("get_note_statistics", () => {
    it("computes counts across all pages without truncating at 50", async () => {
      const page1 = Array.from({ length: 50 }, (_, i) =>
        makeNote({ id: `n1-${i}`, category: "meeting" }),
      );
      const page2 = Array.from({ length: 12 }, (_, i) =>
        makeNote({ id: `n2-${i}`, category: "idea" }),
      );
      vi.mocked(repo.findAll)
        .mockResolvedValueOnce({ data: page1, total: 62, limit: 500, offset: 0 })
        .mockResolvedValueOnce({ data: page2, total: 62, limit: 500, offset: 50 });
      vi.mocked(repo.getAllTags).mockResolvedValue(["work", "urgent"]);

      const result = await getTool(tools, "get_note_statistics").execute({});
      const stats = JSON.parse(result);

      expect(stats.total).toBe(62);
      expect(stats.byCategory.meeting).toBe(50);
      expect(stats.byCategory.idea).toBe(12);
      expect(stats.allTags).toEqual(["work", "urgent"]);
    });
  });

  describe("create_note", () => {
    it("creates a note through NoteService with title trimming", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote());

      const result = await getTool(tools, "create_note").execute({
        title: "  Meeting Notes  ",
        content: "Discussed roadmap",
        category: "meeting",
        tags: ["work"],
      });
      const parsed = JSON.parse(result);

      expect(parsed.title).toBe("Meeting Notes");
      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Meeting Notes", content: "Discussed roadmap" }),
      );
    });

    it("defaults category to general when not provided", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote({ category: "general" }));

      await getTool(tools, "create_note").execute({
        title: "Quick note",
        content: "Some content",
      });

      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ category: "general" }));
    });
  });

  describe("update_note", () => {
    it("updates and returns JSON", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeNote({ title: "Updated Title" }));

      const result = await getTool(tools, "update_note").execute({
        id: NOTE_ID_1,
        title: "Updated Title",
      });
      const parsed = JSON.parse(result);

      expect(parsed.title).toBe("Updated Title");
    });

    it("returns not-found when note does not exist", async () => {
      vi.mocked(repo.update).mockResolvedValue(null);

      const result = await getTool(tools, "update_note").execute({ id: MISSING_ID, title: "Y" });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const result = await getTool(tools, "update_note").execute({ id: "bad-id", title: "Y" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.update).not.toHaveBeenCalled();
    });
  });

  describe("delete_note", () => {
    it("deletes and returns success message", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeNote());
      vi.mocked(repo.delete).mockResolvedValue(true);

      const result = await getTool(tools, "delete_note").execute({ id: NOTE_ID_1 });
      expect(result).toContain("deleted successfully");
      expect(result).toContain("Meeting Notes");
    });

    it("returns not-found when note doesn't exist", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);

      const result = await getTool(tools, "delete_note").execute({ id: MISSING_ID });
      expect(result).toContain("not found");
    });

    it("rejects invalid UUID without calling repository", async () => {
      const result = await getTool(tools, "delete_note").execute({ id: "bad-id" });

      expect(result).toContain("Error: Invalid id");
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });

  describe("get_all_tags", () => {
    it("returns all tags with count", async () => {
      vi.mocked(repo.getAllTags).mockResolvedValue(["work", "urgent", "ideas"]);

      const result = await getTool(tools, "get_all_tags").execute({});
      const parsed = JSON.parse(result);

      expect(parsed.tags).toEqual(["work", "urgent", "ideas"]);
      expect(parsed.count).toBe(3);
    });

    it("returns message when no tags found", async () => {
      vi.mocked(repo.getAllTags).mockResolvedValue([]);

      const result = await getTool(tools, "get_all_tags").execute({});
      expect(result).toContain("No tags found");
    });
  });
});
