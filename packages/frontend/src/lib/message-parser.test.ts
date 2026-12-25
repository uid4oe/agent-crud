import { describe, expect, it } from "vitest";
import type { AgentTrace } from "../types";
import {
  extractAgentTrace,
  extractRoutingInfo,
  parseMessage,
  parseMessageContent,
  stripCardTags,
} from "./message-parser";

const SAMPLE_TASK = {
  id: "11111111-1111-4111-8111-111111111101",
  title: "Ship release",
  description: "Contains </task-card> and <agent-trace> inside description safely",
  status: "pending",
  priority: "high",
  dueDate: null,
  tags: ["release"],
  createdAt: "2026-04-01T00:00:00.000Z",
  updatedAt: "2026-04-01T00:00:00.000Z",
};

const SAMPLE_NOTE = {
  id: "22222222-2222-4222-8222-222222222201",
  title: "Release Notes",
  content: "Summary of updates with nested {braces} and </note-card>",
  category: "reference",
  tags: ["docs"],
  createdAt: "2026-04-01T00:00:00.000Z",
  updatedAt: "2026-04-01T00:00:00.000Z",
};

const SAMPLE_TRACE: AgentTrace = {
  version: 1,
  routedAgent: "TaskAgent",
  rationale: "Task domain intent routed to TaskAgent",
  crossDomain: false,
  totalDurationMs: 36,
  tools: [
    {
      id: "tool-1",
      toolName: "create_task",
      agentName: "TaskAgent",
      domain: "task",
      access: "write",
      crossDomain: false,
      argsSummary: 'title="Ship {release} </agent-trace>"',
      resultSummary: 'Created "Ship {release}"',
      status: "ok",
      durationMs: 28,
    },
  ],
};

describe("message-parser", () => {
  describe("extractRoutingInfo", () => {
    it("extracts specialist and RouterAgent names from routing tags", () => {
      expect(extractRoutingInfo("<routing-info>TaskAgent</routing-info>\nCreated task.")).toBe(
        "TaskAgent",
      );
      expect(extractRoutingInfo("<routing-info> NoteAgent </routing-info>Hello")).toBe("NoteAgent");
      expect(extractRoutingInfo("<routing-info>RouterAgent</routing-info>\nSummary")).toBe(
        "RouterAgent",
      );
    });

    it("returns null when routing tag is absent or incomplete while streaming", () => {
      expect(extractRoutingInfo("Plain assistant text")).toBeNull();
      expect(extractRoutingInfo("<routing-info>TaskAg")).toBeNull();
      expect(extractRoutingInfo("<routing-info>   </routing-info>")).toBeNull();
    });
  });

  describe("extractAgentTrace", () => {
    it("extracts valid trace including nested braces and closing-tag literals inside strings", () => {
      const content = [
        "<routing-info>TaskAgent</routing-info>",
        "Created your task!",
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
        `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      ].join("\n");

      expect(extractAgentTrace(content)).toEqual(SAMPLE_TRACE);
    });

    it("returns null for absent, unclosed, malformed JSON, or schema-invalid traces", () => {
      expect(extractAgentTrace("Plain response without trace")).toBeNull();
      expect(extractAgentTrace('Done\n<agent-trace>{"version":1,"routedAgent":"Task')).toBeNull();
      expect(extractAgentTrace("<agent-trace>{not valid json}</agent-trace>")).toBeNull();
      expect(
        extractAgentTrace(
          `<agent-trace>${JSON.stringify({ ...SAMPLE_TRACE, version: 2 })}</agent-trace>`,
        ),
      ).toBeNull();
      expect(
        extractAgentTrace(
          `<agent-trace>${JSON.stringify({
            ...SAMPLE_TRACE,
            tools: [{ ...SAMPLE_TRACE.tools[0], domain: "unknown" }],
          })}</agent-trace>`,
        ),
      ).toBeNull();
      expect(
        extractAgentTrace(
          `<agent-trace>${JSON.stringify({ ...SAMPLE_TRACE, totalDurationMs: -5 })}</agent-trace>`,
        ),
      ).toBeNull();
      expect(
        extractAgentTrace(
          `<agent-trace>${JSON.stringify({ ...SAMPLE_TRACE, tools: "not-array" })}</agent-trace>`,
        ),
      ).toBeNull();
    });

    it("ignores literal <agent-trace> markup embedded inside an entity card JSON string", () => {
      const noteWithEmbeddedTrace = {
        ...SAMPLE_NOTE,
        content: `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      };
      const content = `Saved note.\n<note-card>${JSON.stringify(noteWithEmbeddedTrace)}</note-card>`;
      expect(extractAgentTrace(content)).toBeNull();
    });
  });

  describe("stripCardTags", () => {
    it("strips routing info, complete entity cards, and agent trace tags", () => {
      const content = [
        "<routing-info>TaskAgent</routing-info>",
        "Created your task!",
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
        `<note-card>${JSON.stringify(SAMPLE_NOTE)}</note-card>`,
        `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      ].join("\n");

      expect(stripCardTags(content)).toBe("Created your task!");
    });

    it("strips incomplete streaming tags and partial opening tag prefixes including <agent-trace>", () => {
      expect(stripCardTags("<routing-info>Task")).toBe("");
      expect(stripCardTags("<rou")).toBe("");
      expect(stripCardTags('Created task!\n<task-card>{"id":"123","title":"Draft')).toBe(
        "Created task!",
      );
      expect(stripCardTags("Done!\n<note-c")).toBe("Done!");
      expect(stripCardTags('Progress updated!\n<goal-card>{"id":')).toBe("Progress updated!");
      expect(stripCardTags('Done!\n<agent-trace>{"version":1,"tools":[')).toBe("Done!");
      expect(stripCardTags("Done!\n<agent-tr")).toBe("Done!");
      expect(stripCardTags("Done!\n<age")).toBe("Done!");
      expect(
        stripCardTags('Done!\n<task-card>{"id":"1","description":"Handles </task-card> safely'),
      ).toBe("Done!");
      expect(
        stripCardTags(
          'Done!\n<agent-trace>{"version":1,"tools":[{"argsSummary":"literal </agent-trace> tail',
        ),
      ).toBe("Done!");
    });

    it("preserves normal prose containing less-than characters", () => {
      expect(stripCardTags("Keep latency < 50ms for smooth UX")).toBe(
        "Keep latency < 50ms for smooth UX",
      );
    });
  });

  describe("parseMessageContent", () => {
    it("parses multiple cards interleaved with text while omitting metadata blocks", () => {
      const content = [
        "<routing-info>TaskAgent</routing-info>",
        "Here are your items:",
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
        "And a note:",
        `<note-card>${JSON.stringify(SAMPLE_NOTE)}</note-card>`,
        `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      ].join("\n");

      const segments = parseMessageContent(content);
      expect(segments).toHaveLength(4);
      expect(segments[0]).toEqual({ type: "text", content: "Here are your items:" });
      expect(segments[1].type).toBe("task-card");
      if (segments[1].type === "task-card") {
        expect(segments[1].data.title).toBe("Ship release");
        expect(segments[1].data.description).toContain("</task-card>");
      }
      expect(segments[2]).toEqual({ type: "text", content: "And a note:" });
      expect(segments[3].type).toBe("note-card");
    });

    it("skips malformed JSON cards without throwing", () => {
      const content = "Before <task-card>{not valid json}</task-card> After";
      const segments = parseMessageContent(content);
      expect(segments).toEqual([
        { type: "text", content: "Before" },
        { type: "text", content: "After" },
      ]);
    });

    it("does not emit raw markup for an unclosed streaming card or trace tag", () => {
      expect(parseMessageContent('Created item!\n<goal-card>{"id":"abc"')).toEqual([
        { type: "text", content: "Created item!" },
      ]);
      expect(parseMessageContent('Created item!\n<agent-trace>{"version":1')).toEqual([
        { type: "text", content: "Created item!" },
      ]);
    });
  });

  describe("parseMessage", () => {
    it("returns structured cleanText, routingAgent, entity arrays, and trace", () => {
      const content = [
        "<routing-info>TaskAgent</routing-info>",
        "Created your task and companion note.",
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
        `<note-card>${JSON.stringify(SAMPLE_NOTE)}</note-card>`,
        `<agent-trace>${JSON.stringify(SAMPLE_TRACE)}</agent-trace>`,
      ].join("\n");

      const parsed = parseMessage(content);
      expect(parsed.cleanText).toBe("Created your task and companion note.");
      expect(parsed.routingAgent).toBe("TaskAgent");
      expect(parsed.tasks).toHaveLength(1);
      expect(parsed.tasks[0].title).toBe("Ship release");
      expect(parsed.notes).toHaveLength(1);
      expect(parsed.notes[0].title).toBe("Release Notes");
      expect(parsed.goals).toHaveLength(0);
      expect(parsed.trace).toEqual(SAMPLE_TRACE);
    });

    it("strictly rejects malformed inline entity card payloads missing required fields or valid enums", () => {
      const content = [
        "Summary:",
        '<task-card>{"id":"1","title":"No status"}</task-card>',
        '<task-card>{"id":"2","title":"Numeric status","status":123}</task-card>',
        '<task-card>{"id":"   ","title":"Blank id","status":"pending"}</task-card>',
        '<task-card>{"id":"3","title":"Bad enum","status":"archived"}</task-card>',
        '<note-card>{"id":"n1","title":"Bad cat","category":"unknown"}</note-card>',
        '<goal-card>{"id":"g1","title":"Bad goal","status":"active","category":"invalid"}</goal-card>',
        '<goal-card>{"id":"g2","title":"Bad milestones","status":"active","category":"other","milestones":"oops"}</goal-card>',
        `<task-card>${JSON.stringify(SAMPLE_TASK)}</task-card>`,
      ].join("\n");

      const parsed = parseMessage(content);
      expect(parsed.tasks).toHaveLength(1);
      expect(parsed.tasks[0].id).toBe(SAMPLE_TASK.id);
      expect(parsed.notes).toHaveLength(0);
      expect(parsed.goals).toHaveLength(0);

      const segments = parseMessageContent(content);
      expect(segments.filter((s) => s.type !== "text")).toHaveLength(1);
    });
  });
});
