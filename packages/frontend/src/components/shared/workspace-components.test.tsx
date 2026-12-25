import { ListTodo } from "lucide-react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import type * as ReactDom from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { useToastState } from "../../app/providers/ToastProvider";
import { formatNoteExcerpt } from "../../lib/markdown";
import { NotFoundPage } from "../../pages/NotFoundPage";
import type { Goal, Note, Task } from "../../types";
import { ChatInput } from "../chat/ChatInput";
import { DemoController, DemoTriggerButton } from "../chat/DemoController";
import { WelcomeScreen } from "../chat/WelcomeScreen";
import { DeleteDialog } from "../feedback/DeleteDialog";
import { EmptyFilterState } from "../feedback/EmptyFilterState";
import { EmptyResourceState } from "../feedback/EmptyResourceState";
import { PageError } from "../feedback/PageError";
import { Toast } from "../feedback/Toast";
import { ToastContainer } from "../feedback/ToastContainer";
import { GoalCard } from "../goals/GoalCard";
import { GoalForm } from "../goals/GoalForm";
import { goalToFormData } from "../goals/goal-dialogs.data";
import { MilestoneList } from "../goals/MilestoneList";
import { shouldNavigateToChatOnDemoReset } from "../layout/nav-items";
import { NoteCard } from "../notes/NoteCard";
import { NoteExcerpt } from "../notes/NoteExcerpt";
import { NoteForm } from "../notes/NoteForm";
import { NoteMarkdownPreview } from "../notes/NoteMarkdownPreview";
import { noteToFormData } from "../notes/note-dialogs.data";
import { TaskCard } from "../tasks/TaskCard";
import { TaskForm } from "../tasks/TaskForm";
import { TaskKanban } from "../tasks/TaskKanban";
import { taskToFormData } from "../tasks/task-dialogs.data";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { CardActionPill } from "./CardActionPill";
import { EntityFormDialog, FIELD_ERROR_CLASS } from "./EntityFormDialog";
import { FilterSortBar } from "./FilterSortBar";
import { createKanbanCoordinateGetter } from "./kanban-keyboard";
import { ResourceDialogs, type ResourceFormComponentProps } from "./ResourceDialogs";
import { ResourcePageHeader } from "./ResourcePageHeader";
import { ResourcePageLayout } from "./ResourcePageLayout";
import { SearchInput } from "./SearchInput";
import { TagPillList } from "./TagPillList";

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactDom>();
  return {
    ...actual,
    createPortal: (children: ReactNode) => children,
  };
});

vi.mock("../../app/providers/ToastProvider", () => ({
  useToast: vi.fn(() => ({ addToast: vi.fn(), removeToast: vi.fn() })),
  useToastState: vi.fn(() => []),
}));

const SAMPLE_TASK: Task = {
  id: "task-101",
  title: "Finalize Q2 launch checklist",
  description: "Verify release criteria and docs",
  status: "in_progress",
  priority: "high",
  dueDate: "2026-04-20T00:00:00.000Z",
  tags: ["launch", "work"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_NOTE: Note = {
  id: "note-201",
  title: "Architecture principles",
  content:
    "## Core Rules\n\n- Keep **domain** pure\n- Use `tRPC` end-to-end\n\n1. Test first\n2. Ship cleanly",
  category: "reference",
  tags: ["architecture", "engineering"],
  createdAt: "2026-04-15T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

const SAMPLE_GOAL: Goal = {
  id: "goal-301",
  title: "Run a half marathon",
  description: "Finish 21K comfortably",
  status: "active",
  category: "fitness",
  targetDate: "2026-08-15T00:00:00.000Z",
  milestones: [
    {
      id: "m1",
      goalId: "goal-301",
      title: "Run 5K",
      completed: true,
      sortOrder: 0,
      createdAt: "2026-04-01T10:00:00.000Z",
    },
    {
      id: "m2",
      goalId: "goal-301",
      title: "Run 10K",
      completed: true,
      sortOrder: 1,
      createdAt: "2026-04-02T10:00:00.000Z",
    },
    {
      id: "m3",
      goalId: "goal-301",
      title: "Run 15K",
      completed: false,
      sortOrder: 2,
      createdAt: "2026-04-03T10:00:00.000Z",
    },
    {
      id: "m4",
      goalId: "goal-301",
      title: "Practice 21K",
      completed: false,
      sortOrder: 3,
      createdAt: "2026-04-04T10:00:00.000Z",
    },
    {
      id: "m5",
      goalId: "goal-301",
      title: "Race day",
      completed: false,
      sortOrder: 4,
      createdAt: "2026-04-05T10:00:00.000Z",
    },
  ],
  createdAt: "2026-04-01T10:00:00.000Z",
  updatedAt: "2026-04-15T10:00:00.000Z",
};

describe("workspace components", () => {
  it("renders TaskCard cleanly with clickable status badge, clickable tags, and zero native select clutter", () => {
    const html = renderToStaticMarkup(
      <TaskCard
        task={SAMPLE_TASK}
        onStatusChange={() => {}}
        onPriorityChange={() => {}}
        onTagClick={() => {}}
        activeTag="launch"
      />,
    );

    expect(html).not.toContain("<select");
    expect(html).not.toContain("animate-spin");
    expect(html).toContain("lucide-circle-dot");
    expect(html).toContain(
      'aria-label="Status: In Progress for Finalize Q2 launch checklist. Click to move to Completed"',
    );
    expect(html).toContain(
      'aria-label="Priority: High for Finalize Q2 launch checklist. Click to set Low"',
    );
    expect(html).toContain('<button type="button" aria-pressed="true"');
    expect(html).toContain(">launch</button>");
    expect(html).toContain(">work</button>");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain("break-words");

    // Normal priority tasks stay calm at rest on hover-capable devices while staying visible on touch devices
    const normalEditableHtml = renderToStaticMarkup(
      <TaskCard task={{ ...SAMPLE_TASK, priority: "normal" }} onPriorityChange={() => {}} />,
    );
    expect(normalEditableHtml).toContain(
      'aria-label="Priority: Normal for Finalize Q2 launch checklist. Click to set High"',
    );
    expect(normalEditableHtml).toContain(
      "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100",
    );
    expect(normalEditableHtml).toContain("text-gray-500");
    expect(normalEditableHtml).not.toContain("animate-spin");

    // Read-only normal priority tasks render no dash icon clutter
    const normalReadOnlyHtml = renderToStaticMarkup(
      <TaskCard task={{ ...SAMPLE_TASK, priority: "normal" }} />,
    );
    expect(normalReadOnlyHtml).not.toContain("Normal priority");

    // Completed TaskCard avoids compounding opacity-75 and keeps WCAG AA text/icon contrast
    const completedHtml = renderToStaticMarkup(
      <TaskCard
        task={{ ...SAMPLE_TASK, status: "completed", priority: "low" }}
        onStatusToggle={() => {}}
        onStatusChange={() => {}}
        onPriorityChange={() => {}}
      />,
    );
    expect(completedHtml).not.toContain("opacity-75");
    expect(completedHtml).toContain("bg-gray-50/50");
    expect(completedHtml).toContain("text-ink-faded");
    expect(completedHtml).toContain("text-green-600");
    expect(completedHtml).toContain("text-blue-600");
    expect(completedHtml).toContain(
      "h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7",
    );
    expect(completedHtml).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[26px]");

    const pendingHtml = renderToStaticMarkup(
      <TaskCard task={{ ...SAMPLE_TASK, status: "pending" }} onStatusToggle={() => {}} />,
    );
    expect(pendingHtml).toContain("text-gray-500");
    expect(pendingHtml).not.toContain("text-gray-400");
  });

  it("cleans Markdown table separator rows, table pipes, tilde code fences, and balanced-paren URLs in formatNoteExcerpt", () => {
    const richMarkdown = [
      "~~~ts",
      "const ok = true;",
      "~~~",
      "| Service | Latency | Docs |",
      "| :--- | ---: | :---: |",
      "| Auth | 12ms | [Wiki](https://en.wikipedia.org/wiki/Markdown_(markup_language)) |",
      "![Chart](https://example.com/img_(2026).png)",
    ].join("\n");

    const excerpt = formatNoteExcerpt(richMarkdown);
    expect(excerpt).not.toContain("~~~");
    expect(excerpt).not.toContain("---");
    expect(excerpt).not.toContain("|");
    expect(excerpt).toContain("const ok = true;");
    expect(excerpt).toContain("Service · Latency · Docs");
    expect(excerpt).toContain("Auth · 12ms · Wiki");
    expect(excerpt).not.toContain("Wiki)");
    expect(excerpt).toContain("Chart");
    expect(excerpt).not.toContain("Chart)");
  });

  it("renders NoteCard with clean line-clamped excerpt, no native select, and full Markdown in non-compact preview", () => {
    const excerpt = formatNoteExcerpt(SAMPLE_NOTE.content);
    expect(excerpt).toContain("Core Rules");
    expect(excerpt).toContain("• Keep domain pure");
    expect(excerpt).toContain("• Use tRPC end-to-end");
    expect(excerpt).not.toContain("## ");
    expect(excerpt).not.toContain("**");
    expect(excerpt).not.toContain("`");

    const cardHtml = renderToStaticMarkup(
      <NoteCard
        note={SAMPLE_NOTE}
        onEdit={() => {}}
        onTagClick={() => {}}
        activeTag="architecture"
      />,
    );

    expect(cardHtml).not.toContain("<select");
    expect(cardHtml).toContain("line-clamp-4");
    expect(cardHtml).toContain("Core Rules");
    expect(cardHtml).toMatch(
      /<h3[^>]*><button type="button"[^>]*after:z-\[1\][^>]*>Architecture principles<\/button><\/h3>/,
    );
    expect(cardHtml).toContain(">architecture</button>");
    expect(cardHtml).toContain(">engineering</button>");

    // Full formatted Markdown renders inside NoteForm preview (non-compact)
    const fullPreviewHtml = renderToStaticMarkup(
      <NoteMarkdownPreview content={SAMPLE_NOTE.content} />,
    );
    expect(fullPreviewHtml).toContain("<ul");
    expect(fullPreviewHtml).toContain("<ol");
    expect(fullPreviewHtml).toContain("<strong");
    expect(fullPreviewHtml).toContain("<code");
  });

  it("renders GoalCard cleanly without inline native select dropdown clutter", () => {
    const html = renderToStaticMarkup(
      <GoalCard goal={SAMPLE_GOAL} onToggleMilestone={() => {}} onEdit={() => {}} />,
    );

    expect(html).not.toContain("<select");
    expect(html).not.toContain("animate-spin");
    expect(html).toContain("line-clamp-3");
    expect(html).toContain("Run a half marathon");
    expect(html).toContain("2/5 (40%)");
  });

  it("renders MilestoneList with accessible progressbar, percentage, and full-row toggle buttons", () => {
    const html = renderToStaticMarkup(
      <MilestoneList
        milestones={SAMPLE_GOAL.milestones}
        goalTitle={SAMPLE_GOAL.title}
        onToggle={() => {}}
      />,
    );

    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="40"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain('aria-label="Run a half marathon progress"');
    expect(html).toContain('aria-valuetext="2 of 5 milestones (40%)"');
    expect(html).toContain("border-gray-500");
    expect(html).toContain("bg-emerald-600");
    expect(html).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[28px]");
    expect(html).toContain("2/5 (40%)");
    expect(html).toMatch(
      /<button type="button" aria-pressed="true"[^>]*>.*?Run 5K<\/span><\/button>/,
    );
    expect(html).toMatch(
      /<button type="button" aria-pressed="false"[^>]*>.*?Run 15K<\/span><\/button>/,
    );

    const untitledHtml = renderToStaticMarkup(
      <MilestoneList milestones={SAMPLE_GOAL.milestones} onToggle={() => {}} />,
    );
    expect(untitledHtml).toContain('aria-label="Goal progress"');
  });

  it("renders ResourcePageHeader with an h1 landmark heading, polite status count, and truncated total support", () => {
    const html = renderToStaticMarkup(
      <ResourcePageHeader
        title="Tasks"
        noun="task"
        totalCount={5}
        filteredCount={2}
        hasActiveFilter
        createLabel="New Task"
        onCreate={() => {}}
      />,
    );

    expect(html).toContain("<h1");
    expect(html).not.toContain("<h2");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain("2 of 5 tasks");

    const truncatedHeaderHtml = renderToStaticMarkup(
      <ResourcePageHeader
        title="Tasks"
        noun="task"
        totalCount={75}
        loadedCount={50}
        filteredCount={50}
        hasActiveFilter={false}
        createLabel="New Task"
        onCreate={() => {}}
      />,
    );
    expect(truncatedHeaderHtml).toContain("Showing 50 of 75 tasks");

    const truncatedFilteredHtml = renderToStaticMarkup(
      <ResourcePageHeader
        title="Tasks"
        noun="task"
        totalCount={120}
        loadedCount={100}
        filteredCount={12}
        hasActiveFilter
        createLabel="New Task"
        onCreate={() => {}}
      />,
    );
    expect(truncatedFilteredHtml).toContain("12 of 100 loaded tasks (120 total)");
  });

  it("renders FilterSortBar clearable Sort by… option, compact tag dropdown, and conditional direction toggle", () => {
    const withoutSort = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
          { key: "tag", label: "All Tags", options: [{ value: "work", label: "#work" }] },
        ]}
        activeFilters={{}}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort={undefined}
        sortOrder="desc"
        onSortChange={() => {}}
      />,
    );
    expect(withoutSort).toContain("All Tags");
    expect(withoutSort).toContain("#work");
    expect(withoutSort).toContain('<option value="" selected="">Sort by…</option>');
    expect(withoutSort).not.toContain("Sort ascending");

    const withSort = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
        ]}
        activeFilters={{ priority: "high" }}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort="title"
        sortOrder="desc"
        onSortChange={() => {}}
      />,
    );
    expect(withSort).toContain('<option value="">Sort by…</option>');
    expect(withSort).toContain('aria-label="Sorted descending, switch to ascending"');
    expect(withSort).toContain("Clear");
    expect(withSort).toContain("text-base md:text-xs px-3 rounded-full text-ink-faded");

    const withAscSort = renderToStaticMarkup(
      <FilterSortBar
        filters={[]}
        activeFilters={{}}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort="title"
        sortOrder="asc"
        onSortChange={() => {}}
      />,
    );
    expect(withAscSort).toContain('aria-label="Sorted ascending, switch to descending"');

    const withoutClear = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
        ]}
        activeFilters={{ priority: "high" }}
        onFilterChange={() => {}}
        showClearButton={false}
      />,
    );
    expect(withoutClear).not.toContain(">Clear<");
  });

  it("renders KanbanBoard with h2 column headings and container-aware 3-column Kanban in both full and panel modes", () => {
    const fullBoard = renderToStaticMarkup(
      <TaskKanban
        tasks={[SAMPLE_TASK]}
        onEdit={() => {}}
        onDelete={() => {}}
        onStatusChange={() => {}}
      />,
    );

    expect(fullBoard).toContain("<h2");
    expect(fullBoard).toContain("Pending");
    expect(fullBoard).toContain("kanban-container");
    expect(fullBoard).toContain("kanban-cols-3");
    expect(fullBoard).toContain('aria-live="polite"');

    const panelBoard = renderToStaticMarkup(
      <TaskKanban
        tasks={[SAMPLE_TASK]}
        compact
        onEdit={() => {}}
        onDelete={() => {}}
        onStatusChange={() => {}}
      />,
    );
    expect(panelBoard).toContain("kanban-container");
    expect(panelBoard).toContain("kanban-cols-3");
    expect(panelBoard).toContain("<h2");
  });

  it("jumps directly between column droppable rects in createKanbanCoordinateGetter", () => {
    const getter = createKanbanCoordinateGetter(["pending", "in_progress", "completed"], "columns");
    const droppableRects = new Map([
      ["pending", { left: 0, top: 0, right: 300, bottom: 500, width: 300, height: 500 }],
      ["in_progress", { left: 320, top: 0, right: 620, bottom: 500, width: 300, height: 500 }],
      ["completed", { left: 640, top: 0, right: 940, bottom: 500, width: 300, height: 500 }],
    ]);

    const preventDefault = vi.fn();
    const nextRight = getter(
      { code: "ArrowRight", key: "ArrowRight", preventDefault } as unknown as KeyboardEvent,
      {
        active: "task-101",
        currentCoordinates: { x: 150, y: 100 },
        context: { droppableRects } as unknown as Parameters<typeof getter>[1]["context"],
      },
    );

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(nextRight).toEqual({ x: 470, y: 48 });

    const nextLeft = getter(
      { code: "ArrowLeft", key: "ArrowLeft", preventDefault } as unknown as KeyboardEvent,
      {
        active: "task-101",
        currentCoordinates: { x: 470, y: 48 },
        context: { droppableRects } as unknown as Parameters<typeof getter>[1]["context"],
      },
    );
    expect(nextLeft).toEqual({ x: 150, y: 48 });

    const wideCardRight = getter(
      { code: "ArrowRight", key: "ArrowRight", preventDefault } as unknown as KeyboardEvent,
      {
        active: "task-101",
        currentCoordinates: { x: 12, y: 48 },
        context: {
          droppableRects,
          collisionRect: { left: 12, top: 48, right: 288, bottom: 168, width: 276, height: 120 },
        } as unknown as Parameters<typeof getter>[1]["context"],
      },
    );
    expect(wideCardRight).toEqual({ x: 332, y: 48 });

    const rowGetter = createKanbanCoordinateGetter(["general", "idea", "reference"], "rows");
    const rowRects = new Map([
      ["general", { left: 0, top: 0, right: 600, bottom: 200, width: 600, height: 200 }],
      ["idea", { left: 0, top: 220, right: 600, bottom: 268, width: 600, height: 48 }],
      ["reference", { left: 0, top: 288, right: 600, bottom: 588, width: 600, height: 300 }],
    ]);
    const ontoEmptyRow = rowGetter(
      { code: "ArrowDown", key: "ArrowDown", preventDefault } as unknown as KeyboardEvent,
      {
        active: "note-201",
        currentCoordinates: { x: 12, y: 20 },
        context: {
          droppableRects: rowRects,
          collisionRect: { left: 12, top: 20, right: 312, bottom: 170, width: 300, height: 150 },
        } as unknown as Parameters<typeof getter>[1]["context"],
      },
    );
    expect(ontoEmptyRow).toEqual({ x: 150, y: 220 });

    // Vertically stacked columns (narrow container) support ArrowDown/ArrowUp column jumping
    const stackedColumnRects = new Map([
      ["pending", { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 }],
      ["in_progress", { left: 0, top: 220, right: 320, bottom: 420, width: 320, height: 200 }],
      ["completed", { left: 0, top: 440, right: 320, bottom: 640, width: 320, height: 200 }],
    ]);
    const stackedDown = getter(
      { code: "ArrowDown", key: "ArrowDown", preventDefault } as unknown as KeyboardEvent,
      {
        active: "task-101",
        currentCoordinates: { x: 160, y: 80 },
        context: { droppableRects: stackedColumnRects } as unknown as Parameters<
          typeof getter
        >[1]["context"],
      },
    );
    expect(stackedDown).toEqual({ x: 160, y: 268 });
  });

  it("separates disabled from isBusy in ChatInput so paused Auto Demo never renders a spinning loader", () => {
    const pausedHtml = renderToStaticMarkup(
      <ChatInput onSend={() => {}} disabled isBusy={false} isStreaming={false} />,
    );
    expect(pausedHtml).toContain("disabled");
    expect(pausedHtml).not.toContain("animate-spin");
    expect(pausedHtml).toContain('placeholder="Ask about tasks, notes, or goals…"');

    const busyHtml = renderToStaticMarkup(
      <ChatInput onSend={() => {}} disabled isBusy isStreaming={false} />,
    );
    expect(busyHtml).toContain("animate-spin");
  });

  it("renders calm neutral DemoTriggerButton and DemoController with no purple gradient", () => {
    const triggerHtml = renderToStaticMarkup(<DemoTriggerButton onStart={() => {}} />);
    expect(triggerHtml).toContain("Auto Demo");
    expect(triggerHtml).not.toContain("from-purple-600");

    const barHtml = renderToStaticMarkup(
      <DemoController
        isActive
        isPaused
        currentStep={0}
        totalSteps={7}
        currentPrompt={{ label: "Create a task" }}
        disableSkip
        onStop={() => {}}
        onPause={() => {}}
        onResume={() => {}}
        onSkip={() => {}}
      />,
    );

    expect(barHtml).toContain("fixed");
    expect(barHtml).toContain("inset-x-4 bottom-20 md:inset-x-auto md:bottom-6 md:right-6");
    expect(barHtml).toContain("Paused");
    expect(barHtml).not.toContain("bg-purple-50");
    expect(barHtml).not.toContain("from-purple-600");
    expect(barHtml).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Skip to next demo step"/);
  });

  it("renders non-nested polite role=status and assertive role=alert live regions in ToastContainer and clean Toast cards", () => {
    vi.mocked(useToastState).mockReturnValueOnce([
      { id: "t1", message: "Saved", type: "success" },
      { id: "t2", message: "Failed", type: "error" },
    ]);
    const containerHtml = renderToStaticMarkup(<ToastContainer />);
    expect(containerHtml).toContain('role="status"');
    expect(containerHtml).toContain('aria-live="polite"');
    expect(containerHtml).toContain('role="alert"');
    expect(containerHtml).toContain('aria-live="assertive"');

    const successHtml = renderToStaticMarkup(
      <Toast id="t1" message="Saved" type="success" onDismiss={() => {}} />,
    );
    expect(successHtml).toContain("Saved");
    expect(successHtml).not.toContain("aria-live");
    expect(successHtml).not.toContain('role="status"');

    const errorHtml = renderToStaticMarkup(
      <Toast id="t2" message="Failed" type="error" onDismiss={() => {}} />,
    );
    expect(errorHtml).toContain("Failed");
    expect(errorHtml).not.toContain("aria-live");
    expect(errorHtml).not.toContain('role="alert"');
  });

  it("renders calm WelcomeScreen with no sandbox sparkle banner, balanced hero wrapping, and no developer-jargon prompt chips", () => {
    const welcomeHtml = renderToStaticMarkup(
      <WelcomeScreen onNewChat={() => {}} isCreating={false} />,
    );
    expect(welcomeHtml).toContain("How can I help you today?");
    expect(welcomeHtml).toMatch(/<h1[^>]*\[text-wrap:balance\]/);
    expect(welcomeHtml).toMatch(/<p[^>]*\[text-wrap:balance\]/);
    expect(welcomeHtml).not.toContain("Interactive Sandbox");
    expect(welcomeHtml).not.toContain("Colloquial goal");
    expect(welcomeHtml).not.toContain("Negation routing");
    expect(welcomeHtml).not.toContain("Aspirational goal");
    expect(welcomeHtml).not.toContain("Multi-domain");
    expect(welcomeHtml).not.toContain("Cross-domain summary");
    expect(welcomeHtml).toContain("Tasks, notes &amp; goals");
    expect(welcomeHtml).toContain("What&#x27;s overdue?");
    expect(welcomeHtml).toContain("High priority");
    expect(welcomeHtml).toContain("Weekly review");
  });

  it("avoids outer header flex-wrap on TaskCard/GoalCard and uses unified .card-action-pill", () => {
    const taskHtml = renderToStaticMarkup(
      <TaskCard task={SAMPLE_TASK} onEdit={() => {}} onDelete={() => {}} />,
    );
    const outerTaskHeader = taskHtml.match(/<div class="group[^>]*><div class="([^"]+)"/);
    expect(outerTaskHeader?.[1]).toBeDefined();
    expect(outerTaskHeader?.[1]).not.toContain("flex-wrap");
    expect(taskHtml).not.toContain("animate-spin");
    expect(taskHtml).toContain('class="card-action-pill"');
    expect(taskHtml).not.toContain("sm:pointer-events-none");

    const goalHtml = renderToStaticMarkup(
      <GoalCard
        goal={{ ...SAMPLE_GOAL, category: "other" }}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    const outerGoalHeader = goalHtml.match(/<div class="group[^>]*><div class="([^"]+)"/);
    expect(outerGoalHeader?.[1]).not.toContain("flex-wrap");
    expect(goalHtml).toContain('class="card-action-pill"');
    expect(goalHtml).toContain("lucide-compass");
    expect(goalHtml).not.toContain("lucide-ellipsis");

    const noteHtml = renderToStaticMarkup(
      <NoteCard note={SAMPLE_NOTE} onEdit={() => {}} onDelete={() => {}} />,
    );
    expect(noteHtml).toContain("z-[2] sm:z-auto");
    expect(noteHtml).toContain('class="card-action-pill"');
  });

  it("aligns MilestoneList checkboxes to the top line for multi-line milestones", () => {
    const html = renderToStaticMarkup(
      <MilestoneList milestones={SAMPLE_GOAL.milestones} onToggle={() => {}} />,
    );
    expect(html).toContain("flex items-start gap-2");
    expect(html).toContain("mt-[1px]");
    expect(html).toContain("leading-snug");
  });

  it("suppresses native WebKit search cancel button in SearchInput", () => {
    const html = renderToStaticMarkup(
      <SearchInput value="launch" onChange={() => {}} placeholder="Search tasks..." />,
    );
    expect(html).toContain("[&amp;::-webkit-search-cancel-button]:appearance-none");
    expect(html).toContain("[&amp;::-webkit-search-decoration]:appearance-none");
    expect(html).toContain('aria-label="Clear search"');
  });

  it("supports compact EmptyResourceState and renders an outline pill in EmptyFilterState", () => {
    const fullHtml = renderToStaticMarkup(
      <EmptyResourceState
        icon={ListTodo}
        title="No tasks yet"
        description="Create your first task."
        createLabel="Create Task"
        onCreateClick={() => {}}
      />,
    );
    expect(fullHtml).toContain("p-12 sm:p-16 min-h-[340px]");
    expect(fullHtml).toContain("w-16 h-16 mb-6");

    const compactHtml = renderToStaticMarkup(
      <EmptyResourceState
        icon={ListTodo}
        title="No tasks yet"
        description="Create your first task."
        createLabel="Create Task"
        onCreateClick={() => {}}
        compact
      />,
    );
    expect(compactHtml).toContain("p-8 min-h-[240px]");
    expect(compactHtml).toContain("w-12 h-12 mb-4");

    const filterHtml = renderToStaticMarkup(<EmptyFilterState onClear={() => {}} />);
    expect(filterHtml).toContain("border-gray-200/70");
    expect(filterHtml).toContain("mt-3 rounded-full bg-white");
    expect(filterHtml).not.toContain("underline-offset-4");
  });

  it("aligns the native calendar picker indicator on date Input controls", () => {
    const dateHtml = renderToStaticMarkup(<Input type="date" aria-label="Due Date" />);
    expect(dateHtml).toContain("[&amp;::-webkit-calendar-picker-indicator]:ml-auto");

    const textHtml = renderToStaticMarkup(<Input type="text" aria-label="Title" />);
    expect(textHtml).not.toContain("webkit-calendar-picker-indicator");
  });

  it("uses accessible ring-purple-text focus rings across primitives and WCAG AA bg-red-600 on destructive Button", () => {
    const lowContrastRing = /ring-purple(?![-\w])/;
    const primitives = [
      renderToStaticMarkup(<Button>Save</Button>),
      renderToStaticMarkup(<Input aria-label="Title" />),
      renderToStaticMarkup(
        <Select aria-label="Status">
          <option value="pending">Pending</option>
        </Select>,
      ),
      renderToStaticMarkup(<Textarea aria-label="Notes" />),
      renderToStaticMarkup(<SearchInput value="" onChange={() => {}} placeholder="Search..." />),
    ];

    for (const html of primitives) {
      expect(html).toContain("ring-purple-text");
      expect(html).not.toMatch(lowContrastRing);
    }

    const destructiveHtml = renderToStaticMarkup(<Button variant="destructive">Delete</Button>);
    expect(destructiveHtml).toContain("focus-visible:ring-purple-text");
    expect(destructiveHtml).toContain("focus-visible:ring-offset-2");
    expect(destructiveHtml).toContain("bg-red-600");
    expect(destructiveHtml).toContain("hover:bg-red-700");
    expect(destructiveHtml).not.toContain("bg-red-500");
  });

  it("renders FilterSortBar active sort styling, directional ArrowUp/ArrowDown icons, and hasExtraFilters/onClearAll", () => {
    const descHtml = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
        ]}
        activeFilters={{}}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort="title"
        sortOrder="desc"
        onSortChange={() => {}}
      />,
    );
    expect(descHtml).toMatch(
      /<select[^>]*name="sort-by"[^>]*border-gray-400 bg-surface text-ink font-medium/,
    );
    expect(descHtml).toContain("lucide-arrow-down");
    expect(descHtml).not.toContain("lucide-arrow-up-down");
    expect(descHtml).not.toContain("rotate-180");

    const ascHtml = renderToStaticMarkup(
      <FilterSortBar
        filters={[]}
        activeFilters={{}}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort="title"
        sortOrder="asc"
        onSortChange={() => {}}
      />,
    );
    expect(ascHtml).toContain("lucide-arrow-up");
    expect(ascHtml).not.toContain("lucide-arrow-up-down");
    expect(ascHtml).not.toContain("rotate-180");

    const onClearAll = vi.fn();
    const onFilterChange = vi.fn();
    const extraFilterHtml = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
        ]}
        activeFilters={{}}
        onFilterChange={onFilterChange}
        hasExtraFilters
        onClearAll={onClearAll}
      />,
    );
    expect(extraFilterHtml).toContain("Clear");

    const barElement = FilterSortBar({
      filters: [
        { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
      ],
      activeFilters: {},
      onFilterChange,
      hasExtraFilters: true,
      onClearAll,
    });
    const children: unknown[] = Array.isArray(barElement.props.children)
      ? barElement.props.children
      : [];
    const clearButton = children.find(
      (child): child is ReactElement<{ onClick?: () => void }> =>
        isValidElement(child) && child.type === "button",
    );
    expect(clearButton).toBeDefined();
    clearButton?.props.onClick?.();
    expect(onClearAll).toHaveBeenCalledTimes(1);
    expect(onFilterChange).not.toHaveBeenCalled();
  });

  it("mutes MilestoneList progress bar and checkboxes on abandoned GoalCard with WCAG AA contrast", () => {
    const abandonedHtml = renderToStaticMarkup(
      <GoalCard goal={{ ...SAMPLE_GOAL, status: "abandoned" }} onToggleMilestone={() => {}} />,
    );
    expect(abandonedHtml).toContain("bg-gray-500");
    expect(abandonedHtml).toContain("border-gray-500");
    expect(abandonedHtml).not.toContain("bg-emerald-600");
    expect(abandonedHtml).not.toContain("bg-emerald-500");
    expect(abandonedHtml).not.toContain("bg-gray-400");
    expect(abandonedHtml).not.toContain("border-gray-400");
    expect(abandonedHtml).toContain('aria-label="Run a half marathon progress"');

    const activeHtml = renderToStaticMarkup(
      <GoalCard goal={SAMPLE_GOAL} onToggleMilestone={() => {}} />,
    );
    expect(activeHtml).toContain("bg-emerald-600");
    expect(activeHtml).toContain("border-emerald-600");
    expect(activeHtml).toContain("border-gray-500");
    expect(activeHtml).not.toContain("bg-emerald-500");
    expect(activeHtml).not.toContain("bg-gray-400");
  });

  it("renders responsive ToastContainer bounds and rounded-2xl Toast", () => {
    vi.mocked(useToastState).mockReturnValueOnce([
      { id: "t-1", message: "Task saved", type: "success" },
    ]);

    const html = renderToStaticMarkup(<ToastContainer />);
    expect(html).toContain("left-[calc(1rem+env(safe-area-inset-left))]");
    expect(html).toContain("right-[calc(1rem+env(safe-area-inset-right))]");
    expect(html).toContain("sm:left-auto sm:w-full sm:max-w-sm");
    expect(html).toContain("rounded-2xl");
    expect(html).not.toContain("rounded-lg");
    expect(html).toContain("Task saved");
  });

  it("renders PageError with Lucide AlertCircle icon and EmptyResourceState with h2 heading", () => {
    const errorHtml = renderToStaticMarkup(
      <PageError resourceName="tasks" message="Request timed out" />,
    );
    expect(errorHtml).toContain("lucide-circle-alert");
    expect(errorHtml).toContain("text-red-600");
    expect(errorHtml).not.toMatch(/>\s*!\s*</);

    const emptyHtml = renderToStaticMarkup(
      <EmptyResourceState
        icon={ListTodo}
        title="No tasks yet"
        description="Create your first task."
        createLabel="Create Task"
        onCreateClick={() => {}}
      />,
    );
    expect(emptyHtml).toContain("<h2");
    expect(emptyHtml).not.toContain("<h3");
    expect(emptyHtml).toContain("bg-ink");
  });

  it("associates DeleteDialog confirmation copy via aria-describedby and supports row skeletons", () => {
    const originalDocument = globalThis.document;
    // @ts-expect-error minimal document stub for portal render in node test env
    globalThis.document = { body: {} };
    try {
      const dialogHtml = renderToStaticMarkup(
        <DeleteDialog
          open
          onClose={() => {}}
          onConfirm={() => {}}
          isLoading={false}
          resourceType="Task"
          resourceName="Finalize Q2 launch checklist"
        />,
      );
      const describedByMatch = dialogHtml.match(/role="dialog"[^>]*aria-describedby="([^"]+)"/);
      expect(describedByMatch?.[1]).toBeDefined();
      const descriptionId = describedByMatch?.[1] ?? "";
      expect(dialogHtml).toContain(`<p id="${descriptionId}"`);
      expect(dialogHtml).toContain("Finalize Q2 launch checklist");
      expect(dialogHtml).toContain("max-h-[90dvh]");
      expect(dialogHtml).toContain("sm:top-7 sm:right-7");
    } finally {
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }

    const rowSkeletonHtml = renderToStaticMarkup(
      <ResourcePageLayout
        isLoading
        error={null}
        resourceName="notes"
        title="Notes"
        skeletonLayout="rows"
      >
        <div />
      </ResourcePageLayout>,
    );
    expect(rowSkeletonHtml).toContain("flex flex-col gap-5");
    expect(rowSkeletonHtml).toContain("h-full overflow-y-auto");
    expect(rowSkeletonHtml).toContain("pt-16");
    expect(rowSkeletonHtml).toContain('<h1 class="sr-only">Notes</h1>');
    expect(rowSkeletonHtml).toContain('role="status"');
    expect(rowSkeletonHtml).toContain("Loading notes…");
  });

  it("renders DeleteDialog cleanly without empty quotes when resourceName is omitted and sets tabIndex=-1 on role=dialog", () => {
    const originalDocument = globalThis.document;
    // @ts-expect-error minimal document stub for portal render in node test env
    globalThis.document = { body: {} };
    try {
      const html = renderToStaticMarkup(
        <DeleteDialog open onClose={() => {}} onConfirm={() => {}} isLoading resourceType="Task" />,
      );
      expect(html).toContain('role="dialog"');
      expect(html).toContain('tabindex="-1"');
      expect(html).toContain("Are you sure you want to delete this task?");
      expect(html).not.toContain("&quot;&quot;");
      expect(html).not.toContain('delete ""');
    } finally {
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }
  });

  it("renders TagPillList overflow badge with a title listing all hidden tags", () => {
    const html = renderToStaticMarkup(
      <TagPillList tags={["alpha", "beta", "gamma", "delta", "epsilon"]} maxVisible={3} />,
    );
    expect(html).toContain(">+2<");
    expect(html).toContain('title="delta, epsilon"');
  });

  it("renders SearchInput with accessible search semantics and conditional Clear button", () => {
    const emptyHtml = renderToStaticMarkup(
      <SearchInput value="" onChange={() => {}} placeholder="Search notes, tags..." />,
    );
    expect(emptyHtml).toContain('type="search"');
    expect(emptyHtml).toContain('name="search"');
    expect(emptyHtml).toContain('aria-label="Search notes, tags..."');
    expect(emptyHtml).not.toContain('aria-label="Clear search"');

    const filledHtml = renderToStaticMarkup(
      <SearchInput value="launch" onChange={() => {}} placeholder="Search tasks, tags..." />,
    );
    expect(filledHtml).toContain('value="launch"');
    expect(filledHtml).toContain('aria-label="Clear search"');
  });

  it("renders NotFoundPage with unrecognized path, mobile top clearance, and demo-preserving section links", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/tasks-typo?demo=true"]}>
        <NotFoundPage />
      </MemoryRouter>,
    );
    expect(html).toContain("/tasks-typo");
    expect(html).toContain("h-full overflow-y-auto");
    expect(html).toContain("my-auto");
    expect(html).toContain("pt-16 pb-8 md:pt-0");
    expect(html).toContain('href="/chat?demo=true"');
    expect(html).toContain('href="/tasks?demo=true"');
    expect(html).toContain('href="/notes?demo=true"');
    expect(html).toContain('href="/goals?demo=true"');
  });

  it("navigates to /chat on demo reset only when leaving a conversation or unknown route", () => {
    expect(shouldNavigateToChatOnDemoReset("/chat")).toBe(false);
    expect(shouldNavigateToChatOnDemoReset("/chat/")).toBe(false);
    expect(shouldNavigateToChatOnDemoReset("/tasks")).toBe(false);
    expect(shouldNavigateToChatOnDemoReset("/notes")).toBe(false);
    expect(shouldNavigateToChatOnDemoReset("/goals")).toBe(false);
    expect(shouldNavigateToChatOnDemoReset("/chat/abc-123")).toBe(true);
    expect(shouldNavigateToChatOnDemoReset("/unknown")).toBe(true);
  });

  it("uses GPU-composited scaleX progress bar in MilestoneList without transition-all", () => {
    const html = renderToStaticMarkup(
      <MilestoneList milestones={SAMPLE_GOAL.milestones} onToggle={() => {}} />,
    );
    expect(html).toContain("origin-left");
    expect(html).toContain("transition-transform");
    expect(html).toContain("scaleX(0.4)");
    expect(html).not.toContain("transition-all");
  });

  it("renders NoteExcerpt cleanly without MarkdownRenderer and maps domain entities to form data", () => {
    const excerptHtml = renderToStaticMarkup(<NoteExcerpt content={SAMPLE_NOTE.content} />);
    expect(excerptHtml).toContain("Core Rules");
    expect(excerptHtml).toContain("line-clamp-4");

    const emptyExcerptHtml = renderToStaticMarkup(<NoteExcerpt content="   " />);
    expect(emptyExcerptHtml).toContain("Empty note");

    expect(taskToFormData(SAMPLE_TASK)).toEqual({
      title: "Finalize Q2 launch checklist",
      description: "Verify release criteria and docs",
      status: "in_progress",
      priority: "high",
      dueDate: "2026-04-20",
      tags: "launch, work",
    });

    expect(noteToFormData(SAMPLE_NOTE)).toEqual({
      title: "Architecture principles",
      content: SAMPLE_NOTE.content,
      category: "reference",
      tags: "architecture, engineering",
    });

    const reversedMilestonesGoal: Goal = {
      ...SAMPLE_GOAL,
      milestones: [...SAMPLE_GOAL.milestones].reverse(),
    };
    expect(goalToFormData(reversedMilestonesGoal)).toEqual({
      title: "Run a half marathon",
      description: "Finish 21K comfortably",
      status: "active",
      category: "fitness",
      targetDate: "2026-08-15",
      milestones: [
        { id: "m1", title: "Run 5K", completed: true },
        { id: "m2", title: "Run 10K", completed: true },
        { id: "m3", title: "Run 15K", completed: false },
        { id: "m4", title: "Practice 21K", completed: false },
        { id: "m5", title: "Race day", completed: false },
      ],
    });
  });

  it("mounts ResourceDialogs form component only when createOpen or editItem is active", () => {
    const spyForm = vi.fn(() => <div data-testid="mock-form">Mounted Form</div>);

    const closedHtml = renderToStaticMarkup(
      <ResourceDialogs
        FormComponent={spyForm}
        toFormData={taskToFormData}
        resourceType="Task"
        createTitle="Create Task"
        editTitle="Edit Task"
        createOpen={false}
        onCreateOpenChange={() => {}}
        onCreate={() => {}}
        isCreating={false}
        editItem={null}
        onCloseEdit={() => {}}
        onUpdate={() => {}}
        isUpdating={false}
        deleteItem={null}
        onCloseDelete={() => {}}
        onDelete={() => {}}
        isDeleting={false}
        fallbackFocus={null}
      />,
    );
    expect(spyForm).not.toHaveBeenCalled();
    expect(closedHtml).not.toContain("Mounted Form");

    const openHtml = renderToStaticMarkup(
      <ResourceDialogs
        FormComponent={spyForm}
        toFormData={taskToFormData}
        resourceType="Task"
        createTitle="Create Task"
        editTitle="Edit Task"
        createOpen
        onCreateOpenChange={() => {}}
        onCreate={() => {}}
        isCreating={false}
        editItem={null}
        onCloseEdit={() => {}}
        onUpdate={() => {}}
        isUpdating={false}
        deleteItem={null}
        onCloseDelete={() => {}}
        onDelete={() => {}}
        isDeleting={false}
        fallbackFocus={null}
      />,
    );
    expect(spyForm).toHaveBeenCalledTimes(1);
    expect(openHtml).toContain("Mounted Form");
  });

  it("renders WCAG AA empty-note copy, touch-safe CardActionPill and SearchInput/FilterSortBar ergonomics", () => {
    const emptyExcerptHtml = renderToStaticMarkup(<NoteExcerpt content="" />);
    expect(emptyExcerptHtml).toContain("text-ink-faded");
    expect(emptyExcerptHtml).not.toContain("text-gray-400");

    const emptyPreviewHtml = renderToStaticMarkup(<NoteMarkdownPreview content="" />);
    expect(emptyPreviewHtml).toContain("text-ink-faded");
    expect(emptyPreviewHtml).not.toContain("text-gray-400");

    const pillHtml = renderToStaticMarkup(
      <CardActionPill resourceNoun="task" itemTitle="Test" onEdit={() => {}} onDelete={() => {}} />,
    );
    expect(pillHtml).toContain("h-11 w-11 [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:w-6");

    const searchHtml = renderToStaticMarkup(
      <SearchInput value="abc" onChange={() => {}} placeholder="Search tasks..." />,
    );
    expect(searchHtml).toContain("text-base md:text-sm");
    expect(searchHtml).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[36px]");
    expect(searchHtml).toContain("placeholder:text-ink-faded");
    expect(searchHtml).toContain("border-gray-300/90");
    expect(searchHtml).toContain("h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7");

    const filterHtml = renderToStaticMarkup(
      <FilterSortBar
        filters={[
          { key: "priority", label: "All Priorities", options: [{ value: "high", label: "High" }] },
        ]}
        activeFilters={{ priority: "high" }}
        onFilterChange={() => {}}
        sortOptions={[{ value: "title", label: "Title" }]}
        activeSort="title"
        sortOrder="desc"
        onSortChange={() => {}}
      />,
    );
    expect(filterHtml).toContain("text-base md:text-xs");
    expect(filterHtml).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[36px]");
    expect(filterHtml).toContain("border-gray-300");

    const boardHtml = renderToStaticMarkup(
      <TaskKanban
        tasks={[SAMPLE_TASK]}
        onEdit={() => {}}
        onDelete={() => {}}
        onStatusChange={() => {}}
      />,
    );
    expect(boardHtml).toContain("text-ink-faded tabular-nums bg-gray-100");
    expect(boardHtml).toContain("h-11 w-11 [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:w-6");
  });

  it("renders accessible form semantics on TaskForm, NoteForm, GoalForm, and EntityFormDialog", () => {
    expect(FIELD_ERROR_CLASS).toContain("ring-red-500");
    expect(FIELD_ERROR_CLASS).not.toContain("ring-red-400");

    const originalDocument = globalThis.document;
    // @ts-expect-error minimal document stub for portal render in node test env
    globalThis.document = { body: {} };
    try {
      const noteFormHtml = renderToStaticMarkup(
        <NoteForm open onOpenChange={() => {}} onSubmit={() => {}} title="Create Note" />,
      );
      expect(noteFormHtml).toContain('aria-required="true"');
      expect(noteFormHtml).toContain('<span class="text-red-600" aria-hidden="true">*</span>');
      expect(noteFormHtml).toMatch(
        /<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*aria-controls="[^"]+"[^>]*>.*Write<\/button>/,
      );
      const previewTabMatch = noteFormHtml.match(
        /<button[^>]*role="tab"[^>]*aria-selected="false"[^>]*>.*?Preview<\/button>/,
      );
      expect(previewTabMatch?.[0]).toBeDefined();
      expect(previewTabMatch?.[0]).not.toContain("aria-controls=");
      expect(previewTabMatch?.[0]).toContain("text-ink-faded");
      expect(previewTabMatch?.[0]).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[28px]");

      const taskFormHtml = renderToStaticMarkup(
        <TaskForm open onOpenChange={() => {}} onSubmit={() => {}} title="Create Task" />,
      );
      expect(taskFormHtml).toContain('aria-required="true"');
      expect(taskFormHtml).toContain('<span class="text-red-600" aria-hidden="true">*</span>');

      const goalFormHtml = renderToStaticMarkup(
        <GoalForm
          open
          onOpenChange={() => {}}
          onSubmit={() => {}}
          initialData={goalToFormData(SAMPLE_GOAL)}
          title="Edit Goal"
        />,
      );
      expect(goalFormHtml).toContain('aria-required="true"');
      expect(goalFormHtml).toContain('<span class="text-red-600" aria-hidden="true">*</span>');
      expect(goalFormHtml).toContain("text-base md:text-sm");
      expect(goalFormHtml).toContain(
        "min-h-[44px] [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:min-h-[28px]",
      );

      const entityDialogHtml = renderToStaticMarkup(
        <EntityFormDialog
          open
          onOpenChange={() => {}}
          title="Edit Task"
          submitLabel="Save Task"
          isEditing
          onSubmit={() => {}}
          getMarkdown={() => "# Task"}
        >
          <div />
        </EntityFormDialog>,
      );
      expect(entityDialogHtml).toContain(
        '<span class="sr-only" aria-live="polite" aria-atomic="true"></span>',
      );
    } finally {
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }
  });

  it("resolves dynamic edit fallbackFocus in ResourceDialogs to the moved card edit button with fallback", () => {
    let capturedFallbackFocus: ResourceFormComponentProps<Partial<Task>>["fallbackFocus"];
    const spyForm = vi.fn((props: ResourceFormComponentProps<Partial<Task>>) => {
      capturedFallbackFocus = props.fallbackFocus;
      return <div />;
    });
    const defaultTarget = { id: "create-btn" } as unknown as HTMLElement;
    const movedEditButton = {
      isConnected: true,
      hasAttribute: () => false,
    } as unknown as HTMLElement;

    const originalDocument = globalThis.document;
    const querySelector = vi.fn(() => movedEditButton);
    // @ts-expect-error minimal document stub for dynamic fallbackFocus lookup
    globalThis.document = { body: {}, querySelector };
    try {
      renderToStaticMarkup(
        <ResourceDialogs
          FormComponent={spyForm}
          toFormData={(task) => ({ title: task.title })}
          resourceType="Task"
          createTitle="Create Task"
          editTitle="Edit Task"
          createOpen={false}
          onCreateOpenChange={() => {}}
          onCreate={() => {}}
          isCreating={false}
          editItem={SAMPLE_TASK}
          onCloseEdit={() => {}}
          onUpdate={() => {}}
          isUpdating={false}
          deleteItem={null}
          onCloseDelete={() => {}}
          onDelete={() => {}}
          isDeleting={false}
          fallbackFocus={() => defaultTarget}
        />,
      );

      expect(typeof capturedFallbackFocus).toBe("function");
      const resolveFocus = capturedFallbackFocus as () => HTMLElement | null;
      expect(resolveFocus()).toBe(movedEditButton);
      expect(querySelector).toHaveBeenCalledWith(
        '[data-entity-id="task-101"] button[aria-label^="Edit "]',
      );

      querySelector.mockReturnValueOnce(null as unknown as HTMLElement);
      expect(resolveFocus()).toBe(defaultTarget);
    } finally {
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }
  });
});
