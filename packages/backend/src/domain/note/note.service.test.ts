import { beforeEach, describe, expect, it, vi } from "vitest";
import { NoteNotFoundError, NoteTitleRequiredError } from "../shared/errors/index.js";
import { Note } from "./entities/note.entity.js";
import { NoteService } from "./note.service.js";
import type { NoteRepositoryPort } from "./ports/note.repository.port.js";
import type { NoteProps } from "./types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const now = new Date("2026-01-15T12:00:00Z");

function makeNoteProps(overrides: Partial<NoteProps> = {}): NoteProps {
  return {
    id: "note-1",
    title: "Meeting notes",
    content: "Discussed Q1 targets",
    category: "meeting",
    tags: ["work"],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeNote(overrides: Partial<NoteProps> = {}): Note {
  return Note.reconstitute(makeNoteProps(overrides));
}

function createMockRepository(): NoteRepositoryPort {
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

// ---------------------------------------------------------------------------
// Service Tests
// ---------------------------------------------------------------------------

describe("NoteService", () => {
  let service: NoteService;
  let repo: ReturnType<typeof createMockRepository>;

  beforeEach(() => {
    repo = createMockRepository();
    service = new NoteService(repo);
  });

  describe("list", () => {
    it("returns all notes without filters", async () => {
      const paginated = { data: [makeNote()], total: 1, limit: 50, offset: 0 };
      vi.mocked(repo.findAll).mockResolvedValue(paginated);

      const result = await service.list();

      expect(repo.findAll).toHaveBeenCalledWith(undefined);
      expect(result.total).toBe(1);
    });

    it("filters by category while preserving pagination", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeNote()],
        total: 1,
        limit: 10,
        offset: 5,
      });

      const result = await service.list({ category: "meeting" }, { limit: 10, offset: 5 });

      expect(repo.findAll).toHaveBeenCalledWith({ limit: 10, offset: 5 }, { category: "meeting" });
      expect(result.data).toHaveLength(1);
    });

    it("filters by tag while preserving pagination", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeNote()],
        total: 1,
        limit: 50,
        offset: 0,
      });

      const result = await service.list({ tag: "work" });

      expect(repo.findAll).toHaveBeenCalledWith(undefined, { tag: "work" });
      expect(result.data).toHaveLength(1);
    });

    it("combines both category and tag filters with pagination and sorting", async () => {
      vi.mocked(repo.findAll).mockResolvedValue({
        data: [makeNote()],
        total: 1,
        limit: 20,
        offset: 0,
      });

      await service.list(
        { category: "meeting", tag: "work" },
        { limit: 20, offset: 0, sortBy: "title", sortOrder: "asc" },
      );

      expect(repo.findAll).toHaveBeenCalledWith(
        { limit: 20, offset: 0, sortBy: "title", sortOrder: "asc" },
        { category: "meeting", tag: "work" },
      );
    });
  });

  describe("findById", () => {
    it("returns note when found", async () => {
      vi.mocked(repo.findById).mockResolvedValue(makeNote());

      const result = await service.findById("note-1");
      expect(result?.title).toBe("Meeting notes");
    });

    it("returns null when not found", async () => {
      vi.mocked(repo.findById).mockResolvedValue(null);
      expect(await service.findById("missing")).toBeNull();
    });
  });

  describe("create", () => {
    it("creates with defaults", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote({ category: "general" }));

      await service.create({ title: "Quick note", content: "" });

      expect(vi.mocked(repo.create).mock.calls[0][0]).toMatchObject({
        title: "Quick note",
        content: "",
        category: "general",
        tags: [],
      });
    });

    it("trims the title", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote());

      await service.create({ title: "  Trimmed  ", content: "" });

      expect(vi.mocked(repo.create).mock.calls[0][0].title).toBe("Trimmed");
    });

    it("rejects empty title", async () => {
      await expect(service.create({ title: "", content: "" })).rejects.toThrow(
        NoteTitleRequiredError,
      );
      expect(repo.create).not.toHaveBeenCalled();
    });

    it("passes category and tags through", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote());

      await service.create({
        title: "Idea",
        category: "idea",
        tags: ["brainstorm"],
        content: "What if...",
      });

      expect(vi.mocked(repo.create).mock.calls[0][0]).toMatchObject({
        category: "idea",
        tags: ["brainstorm"],
        content: "What if...",
      });
    });

    it("trims, removes empty entries, and deduplicates tags case-insensitively on create", async () => {
      vi.mocked(repo.create).mockResolvedValue(makeNote({ tags: ["Work", "design"] }));

      await service.create({
        title: "Design doc",
        content: "Notes",
        tags: ["  Work ", "", "work", "  ", "design", "DESIGN "],
      });

      expect(vi.mocked(repo.create).mock.calls[0][0].tags).toEqual(["Work", "design"]);
    });
  });

  describe("update", () => {
    it("updates directly without calling findById", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeNote({ content: "Updated" }));

      const result = await service.update({ id: "note-1", content: "Updated" });

      expect(repo.findById).not.toHaveBeenCalled();
      expect(result.content).toBe("Updated");
    });

    it("throws NoteNotFoundError if not found", async () => {
      vi.mocked(repo.update).mockResolvedValue(null);
      await expect(service.update({ id: "x", title: "X" })).rejects.toThrow(NoteNotFoundError);
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).toHaveBeenCalledWith("x", { title: "X" });
    });

    it("rejects empty title update before hitting repository", async () => {
      await expect(service.update({ id: "note-1", title: "" })).rejects.toThrow(
        NoteTitleRequiredError,
      );
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.update).not.toHaveBeenCalled();
    });

    it("only sends provided fields", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeNote());

      await service.update({ id: "note-1", category: "idea" });

      expect(vi.mocked(repo.update).mock.calls[0][1]).toEqual({ category: "idea" });
    });

    it("trims, removes empty entries, and deduplicates tags case-insensitively on update", async () => {
      vi.mocked(repo.update).mockResolvedValue(makeNote({ tags: ["Ref", "api"] }));

      await service.update({
        id: "note-1",
        tags: [" Ref", "ref ", "", "   ", "api", "API"],
      });

      expect(vi.mocked(repo.update).mock.calls[0][1]).toEqual({ tags: ["Ref", "api"] });
    });
  });

  describe("delete", () => {
    it("deletes an existing note directly without calling findById", async () => {
      vi.mocked(repo.delete).mockResolvedValue(true);

      const result = await service.delete({ id: "note-1" });
      expect(result).toBe(true);
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.delete).toHaveBeenCalledWith("note-1");
    });

    it("throws NoteNotFoundError if not found", async () => {
      vi.mocked(repo.delete).mockResolvedValue(false);
      await expect(service.delete({ id: "x" })).rejects.toThrow(NoteNotFoundError);
      expect(repo.findById).not.toHaveBeenCalled();
      expect(repo.delete).toHaveBeenCalledWith("x");
    });
  });

  describe("search", () => {
    it("searches with query and optional category", async () => {
      vi.mocked(repo.search).mockResolvedValue([makeNote()]);

      await service.search("meeting", "meeting");

      expect(repo.search).toHaveBeenCalledWith("meeting", "meeting");
    });
  });

  describe("getAllTags", () => {
    it("returns tags from repository", async () => {
      vi.mocked(repo.getAllTags).mockResolvedValue(["work", "personal"]);

      const tags = await service.getAllTags();
      expect(tags).toEqual(["work", "personal"]);
    });
  });
});

// ---------------------------------------------------------------------------
// Entity Tests
// ---------------------------------------------------------------------------

describe("Note entity", () => {
  const props = (): NoteProps => ({
    id: "n-1",
    title: "Test",
    content: "Content",
    category: "general",
    tags: ["a"],
    createdAt: now,
    updatedAt: now,
  });

  it("reconstitutes from persisted props", () => {
    const note = Note.reconstitute(props());
    expect(note.id).toBe("n-1");
    expect(note.title).toBe("Test");
    expect(note.content).toBe("Content");
    expect(note.category).toBe("general");
  });

  it("returns defensive copy of tags", () => {
    const note = Note.reconstitute(props());
    note.tags.push("mutated");
    expect(note.tags).toEqual(["a"]);
  });

  it("toJSON returns plain object with cloned tags", () => {
    const note = Note.reconstitute(props());
    const json = note.toJSON();
    expect(json.id).toBe("n-1");
    expect(json.tags).toEqual(["a"]);
    json.tags.push("mutated");
    expect(note.tags).toEqual(["a"]);
  });
});
