import { ListTodo } from "lucide-react";
import type { ReactNode } from "react";
import type * as ReactDom from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, ToastQueueController } from "../../app/providers/ToastProvider";
import { EmptyResourceState } from "../feedback/EmptyResourceState";
import { PageError } from "../feedback/PageError";
import { Toast } from "../feedback/Toast";
import { ToastContainer } from "../feedback/ToastContainer";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { ChatInput, MAX_CHAT_MESSAGE_LENGTH, shouldSubmitChatInputKeyDown } from "./ChatInput";
import { resolveChatFallbackFocus } from "./chat-focus";
import { DemoController, DemoTriggerButton } from "./DemoController";
import { EntityPanelContent } from "./EntityPanelContent";
import {
  EntityPanelProvider,
  resolveNextFilteredEntityIds,
  useEntityPanelActions,
} from "./EntityPanelContext";
import { FilterBanner } from "./FilterBanner";
import { PanelResourceShell } from "./PanelResourceShell";

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactDom>();
  return {
    ...actual,
    createPortal: (children: ReactNode) => children,
  };
});

vi.mock("./PanelTasksView", () => ({
  PanelTasksView: () => <div>Tasks panel content</div>,
}));
vi.mock("./PanelNotesView", () => ({
  PanelNotesView: () => <div>Notes panel content</div>,
}));
vi.mock("./PanelGoalsView", () => ({
  PanelGoalsView: () => <div>Goals panel content</div>,
}));

describe("EntityPanelContext multi-domain filter preservation", () => {
  it("preserves filteredEntityIds when switching to a domain that has active filtered IDs", () => {
    const multiDomain = {
      tasks: ["task-1", "task-2"],
      notes: ["note-1"],
    };

    expect(resolveNextFilteredEntityIds(multiDomain, "notes")).toBe(multiDomain);
    expect(resolveNextFilteredEntityIds(multiDomain, "tasks")).toBe(multiDomain);
    // Switching to a domain with no filtered IDs clears the filter cleanly
    expect(resolveNextFilteredEntityIds(multiDomain, "goals")).toBeNull();
    expect(resolveNextFilteredEntityIds(null, "tasks")).toBeNull();
  });

  it("exposes stable panel action callbacks via useEntityPanelActions inside EntityPanelProvider", () => {
    function ActionConsumer() {
      const actions = useEntityPanelActions();
      const keys = Object.keys(actions).sort().join(",");
      return <span>{keys}</span>;
    }

    const html = renderToStaticMarkup(
      <EntityPanelProvider>
        <ActionConsumer />
      </EntityPanelProvider>,
    );
    expect(html).toContain(
      "clearFilter,clearHighlight,closePanel,highlightEntity,openPanel,setDomain,setFilteredEntityIds",
    );
  });
});

describe("ChatInput IME guard & message limit", () => {
  it("ignores Enter during IME composition and Shift+Enter, submitting only plain Enter", () => {
    expect(shouldSubmitChatInputKeyDown({ key: "Enter", shiftKey: false })).toBe(true);
    expect(shouldSubmitChatInputKeyDown({ key: "Enter", shiftKey: true })).toBe(false);
    expect(shouldSubmitChatInputKeyDown({ key: "Enter", shiftKey: false, isComposing: true })).toBe(
      false,
    );
    expect(shouldSubmitChatInputKeyDown({ key: "Enter", shiftKey: false, keyCode: 229 })).toBe(
      false,
    );
    expect(shouldSubmitChatInputKeyDown({ key: "a", shiftKey: false })).toBe(false);
  });

  it("renders textarea with maxLength=20000, iOS zoom guard, contrast placeholder, 44px touch controls, and accessible hint separator", () => {
    const html = renderToStaticMarkup(<ChatInput onSend={() => {}} disabled={false} />);
    expect(html).toContain(`maxLength="${MAX_CHAT_MESSAGE_LENGTH}"`);
    expect(html).toContain('aria-label="Message input"');
    expect(html).toContain("data-chat-input=");
    expect(html).toContain("text-base sm:text-[15px]");
    expect(html).toContain("placeholder:text-ink-faded");
    expect(html).toContain("h-11 w-11 [@media(pointer:fine)]:h-9 [@media(pointer:fine)]:w-9");
    expect(html).toContain("hidden sm:flex");
    expect(html).toContain('<span class="mx-1.5 text-ink-faded" aria-hidden="true">·</span>');
  });
});

describe("DemoController ARIA", () => {
  it("renders aria-valuetext, focus anchors, contrast badge, 44px touch controls, and polite sr-only status announcements", () => {
    const triggerHtml = renderToStaticMarkup(<DemoTriggerButton onStart={() => {}} />);
    expect(triggerHtml).toContain("data-demo-trigger=");
    expect(triggerHtml).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-[32px]");

    const activeHtml = renderToStaticMarkup(
      <DemoController
        isActive
        isPaused={false}
        currentStep={2}
        totalSteps={7}
        currentPrompt={{ label: "Track a goal" }}
        onStop={() => {}}
        onPause={() => {}}
        onResume={() => {}}
        onSkip={() => {}}
      />,
    );
    expect(activeHtml).toContain('aria-valuetext="Step 3 of 7: Track a goal"');
    expect(activeHtml).toContain('aria-live="polite"');
    expect(activeHtml).toContain("Auto Demo. Step 3 of 7: Track a goal");
    expect(activeHtml).toContain("data-demo-pause=");
    expect(activeHtml).toContain("h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8");
    expect(activeHtml).toContain("origin-left");
    expect(activeHtml).toContain("transition-transform");
    expect(activeHtml).toContain("scaleX(");

    const pausedHtml = renderToStaticMarkup(
      <DemoController
        isActive
        isPaused
        currentStep={2}
        totalSteps={7}
        currentPrompt={{ label: "Track a goal" }}
        onStop={() => {}}
        onPause={() => {}}
        onResume={() => {}}
        onSkip={() => {}}
      />,
    );
    expect(pausedHtml).toContain("Auto Demo paused. Step 3 of 7: Track a goal");
    expect(pausedHtml).toContain("Paused");
    expect(pausedHtml).toContain("text-ink-faded");
  });
});

describe("Dialog, FilterBanner, EntityPanelContent, Toast, and UI primitives a11y", () => {
  it("renders Dialog with safe-area padding, 44px touch close target, and proper dialog ARIA", () => {
    const originalDocument = globalThis.document;
    // @ts-expect-error minimal document stub for portal render in node test env
    globalThis.document = { body: {} };
    try {
      const html = renderToStaticMarkup(
        <Dialog open onOpenChange={() => {}}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Example Dialog</DialogTitle>
            </DialogHeader>
            <p>Body</p>
          </DialogContent>
        </Dialog>,
      );

      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain("pt-[max(1rem,env(safe-area-inset-top))]");
      expect(html).toContain("pb-[max(1rem,env(safe-area-inset-bottom))]");
      expect(html).toContain("h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8");
      const labelledBy = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
      expect(labelledBy).toBeTruthy();
      expect(html).toContain(`<h2 id="${labelledBy}"`);
    } finally {
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }
  });

  it("renders FilterBanner as a polite status region with 44px touch Show all button", () => {
    const html = renderToStaticMarkup(
      <FilterBanner showing={2} total={8} label="tasks" onShowAll={() => {}} />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain("min-h-[44px] [@media(pointer:fine)]:min-h-0");
  });

  it("points aria-controls only on the mounted active tab in EntityPanelContent", () => {
    const closedHtml = renderToStaticMarkup(
      <EntityPanelProvider>
        <EntityPanelContent />
      </EntityPanelProvider>,
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      <EntityPanelProvider initialDomain="tasks">
        <EntityPanelContent />
      </EntityPanelProvider>,
    );
    const controlsMatches = [...openHtml.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    expect(controlsMatches).toHaveLength(1);
    expect(controlsMatches[0]).toMatch(/-panel-tasks$/);
    expect(openHtml).toContain(`id="${controlsMatches[0]}" role="tabpanel"`);
    expect(openHtml).not.toContain('-panel-notes"');
    expect(openHtml).not.toContain('-panel-goals"');
    expect(openHtml).toContain("text-ink-faded hover:text-ink");
    expect(openHtml).toContain("overflow-x-auto scrollbar-hide");
    expect(openHtml).toContain("h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8");
  });

  it("renders PageError with role=alert and EmptyResourceState with ink-faded description", () => {
    const errorHtml = renderToStaticMarkup(
      <PageError resourceName="tasks" message="Network unavailable" />,
    );
    expect(errorHtml).toContain('role="alert"');

    const emptyHtml = renderToStaticMarkup(
      <EmptyResourceState
        icon={ListTodo}
        title="No tasks yet"
        description="Add a task to get started."
        createLabel="New Task"
        onCreateClick={() => {}}
      />,
    );
    expect(emptyHtml).toContain("text-ink-faded");
  });

  it("renders accessible Toast icons, disambiguated dismiss labels, and 44px touch dismiss target", () => {
    const successHtml = renderToStaticMarkup(
      <Toast id="t1" message="Task created" type="success" onDismiss={() => {}} />,
    );
    expect(successHtml).toContain("text-green-600");
    expect(successHtml).toContain('aria-label="Dismiss notification: Task created"');
    expect(successHtml).toContain(
      "h-11 w-11 [@media(pointer:fine)]:h-7 [@media(pointer:fine)]:w-7",
    );

    const infoHtml = renderToStaticMarkup(
      <Toast id="t2" message="Workspace synced" type="info" onDismiss={() => {}} />,
    );
    expect(infoHtml).toContain("text-blue-500");
    expect(infoHtml).toContain('aria-label="Dismiss notification: Workspace synced"');

    const errorHtml = renderToStaticMarkup(
      <Toast id="t3" message="Request failed" type="error" onDismiss={() => {}} />,
    );
    expect(errorHtml).toContain("text-red-500");
    expect(errorHtml).toContain('aria-label="Dismiss notification: Request failed"');
  });

  it("renders PanelResourceShell with domain-specific New aria-label and consistent totalCount across header and FilterBanner", () => {
    const html = renderToStaticMarkup(
      <EntityPanelProvider initialDomain="tasks" initialFilteredEntityIds={{ tasks: ["t1"] }}>
        <PanelResourceShell
          domain="tasks"
          label="tasks"
          items={[{ id: "t1" }, { id: "t2" }]}
          totalCount={142}
          isLoading={false}
          error={null}
          onRetry={() => {}}
          onCreate={() => {}}
          emptyIcon={ListTodo}
          emptyTitle="No tasks yet"
          emptyDescription="Add a task."
          emptyCreateLabel="New Task"
          renderContent={() => <div>Board</div>}
          dialogs={null}
        />
      </EntityPanelProvider>,
    );
    expect(html).toContain("142 tasks");
    expect(html).toContain(
      'Showing <span class="font-semibold text-ink">1</span> of <span class="font-semibold text-ink">142</span> tasks',
    );
    expect(html).toContain('aria-label="New task"');
    expect(html).toContain(">New<");
  });

  it("resolves chat fallback focus without ambushing coarse-pointer touch keyboards", () => {
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    const pauseBtn = { id: "pause-btn" } as unknown as HTMLElement;
    const chatInput = { id: "chat-input" } as unknown as HTMLElement;
    const mainEl = { id: "main-content" } as unknown as HTMLElement;

    try {
      // Fine pointer, no active demo -> focuses chat input
      globalThis.window = {
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window & typeof globalThis;
      // @ts-expect-error minimal document stub for node test env
      globalThis.document = {
        querySelector: (selector: string) => {
          if (selector === "[data-chat-input]:not([disabled])") return chatInput;
          return null;
        },
        getElementById: (id: string) => (id === "main-content" ? mainEl : null),
      };
      expect(resolveChatFallbackFocus()).toBe(chatInput);

      // Coarse pointer (phone/touch tablet), no active demo -> skips chat input, falls back to #main-content
      globalThis.window = {
        matchMedia: vi.fn((query: string) => ({ matches: query === "(pointer: coarse)" })),
      } as unknown as Window & typeof globalThis;
      expect(resolveChatFallbackFocus()).toBe(mainEl);

      // Active Auto Demo -> prioritizes [data-demo-pause] even on coarse pointers
      // @ts-expect-error minimal document stub for node test env
      globalThis.document = {
        querySelector: (selector: string) => {
          if (selector === "[data-demo-pause]:not([disabled])") return pauseBtn;
          if (selector === "[data-chat-input]:not([disabled])") return chatInput;
          return null;
        },
        getElementById: (id: string) => (id === "main-content" ? mainEl : null),
      };
      expect(resolveChatFallbackFocus()).toBe(pauseBtn);
    } finally {
      if (originalWindow === undefined) {
        // @ts-expect-error restore undefined window in node test env
        delete globalThis.window;
      } else {
        globalThis.window = originalWindow;
      }
      if (originalDocument === undefined) {
        // @ts-expect-error restore undefined document in node test env
        delete globalThis.document;
      } else {
        globalThis.document = originalDocument;
      }
    }
  });

  it("gives form inputs resting borders, iOS zoom-safe text-base, ink-faded placeholders, and 44px touch Button sizes", () => {
    const inputHtml = renderToStaticMarkup(<Input placeholder="Task title" />);
    expect(inputHtml).toContain("border border-gray-300/90");
    expect(inputHtml).toContain("text-base sm:text-[15px]");
    expect(inputHtml).toContain("placeholder:text-ink-faded");

    const selectHtml = renderToStaticMarkup(
      <Select aria-label="Priority">
        <option value="high">High</option>
      </Select>,
    );
    expect(selectHtml).toContain("border border-gray-300/90");
    expect(selectHtml).toContain("text-base sm:text-[15px]");

    const textareaHtml = renderToStaticMarkup(<Textarea placeholder="Notes..." />);
    expect(textareaHtml).toContain("border border-gray-300/90");
    expect(textareaHtml).toContain("text-base sm:text-[15px]");
    expect(textareaHtml).toContain("placeholder:text-ink-faded");

    const smButtonHtml = renderToStaticMarkup(<Button size="sm">Cancel</Button>);
    expect(smButtonHtml).toContain(
      "min-h-[44px] [@media(pointer:fine)]:min-h-0 h-11 [@media(pointer:fine)]:h-9",
    );

    const iconButtonHtml = renderToStaticMarkup(
      <Button size="icon" aria-label="Settings">
        S
      </Button>,
    );
    expect(iconButtonHtml).toContain(
      "h-11 w-11 [@media(pointer:fine)]:h-10 [@media(pointer:fine)]:w-10",
    );
  });
});

describe("ToastQueueController & ToastContainer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("caps active toasts at 4, suppresses duplicate (message, type), and pauses/resumes timers cleanly", () => {
    const ctrl = new ToastQueueController(5000, 4);

    ctrl.addToast("First", "info");
    ctrl.addToast("Second", "success");
    ctrl.addToast("Third", "info");
    ctrl.addToast("Fourth", "error");
    expect(ctrl.getSnapshot().map((t) => t.message)).toEqual([
      "First",
      "Second",
      "Third",
      "Fourth",
    ]);

    // Adding a 5th evicts oldest ("First")
    ctrl.addToast("Fifth", "info");
    expect(ctrl.getSnapshot().map((t) => t.message)).toEqual([
      "Second",
      "Third",
      "Fourth",
      "Fifth",
    ]);

    // Duplicate (message, type) does not stack and refreshes its timer
    vi.advanceTimersByTime(3000);
    ctrl.addToast("Second", "success");
    expect(ctrl.getSnapshot()).toHaveLength(4);

    // Same message with a DIFFERENT type is allowed (evicts oldest)
    ctrl.addToast("Second", "error");
    expect(ctrl.getSnapshot().some((t) => t.message === "Second" && t.type === "error")).toBe(true);

    // Pause a toast while hovered/focused, advance past original duration, confirm it stays
    const targetId = ctrl.getSnapshot()[ctrl.getSnapshot().length - 1].id;
    vi.advanceTimersByTime(2000);
    ctrl.pauseToast(targetId);
    vi.advanceTimersByTime(10_000);
    expect(ctrl.getSnapshot().some((t) => t.id === targetId)).toBe(true);

    // Resume finishes after the remaining ~3000ms
    ctrl.resumeToast(targetId);
    vi.advanceTimersByTime(2999);
    expect(ctrl.getSnapshot().some((t) => t.id === targetId)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(ctrl.getSnapshot().some((t) => t.id === targetId)).toBe(false);

    ctrl.dispose();
  });

  it("preserves and resumes active toast timers across StrictMode pauseAll/resumeAll cycles", () => {
    const ctrl = new ToastQueueController(5000, 4);

    ctrl.addToast("Mount notice", "info");
    vi.advanceTimersByTime(1000);
    // Simulate StrictMode unmount cleanup followed by remount
    ctrl.pauseAll();
    vi.advanceTimersByTime(3000);
    expect(ctrl.getSnapshot()).toHaveLength(1);

    ctrl.resumeAll();
    vi.advanceTimersByTime(3999);
    expect(ctrl.getSnapshot()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(ctrl.getSnapshot()).toHaveLength(0);

    ctrl.dispose();
  });

  it("keeps ToastContainer polite and assertive live regions permanently mounted even when no toasts are active", () => {
    const emptyHtml = renderToStaticMarkup(
      <ToastProvider>
        <ToastContainer />
      </ToastProvider>,
    );
    expect(emptyHtml).toContain('role="status"');
    expect(emptyHtml).toContain('aria-live="polite"');
    expect(emptyHtml).toContain('role="alert"');
    expect(emptyHtml).toContain('aria-live="assertive"');
    expect(emptyHtml).toContain("pointer-events-none");
  });
});
