import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTES } from "../config";
import { popModalOverlay, pushModalOverlay } from "../lib/overlay";
import { CREATE_NEW_EVENT, createKeyboardShortcutHandler } from "./useKeyboardShortcuts";

function makeKeyEvent(
  overrides: Partial<KeyboardEvent> & { key: string },
): KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  return {
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    target: { tagName: "DIV", isContentEditable: false } as unknown as EventTarget,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe("useKeyboardShortcuts handler", () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;

  let searchFocus: ReturnType<typeof vi.fn>;
  let searchSelect: ReturnType<typeof vi.fn>;
  let fakeBody: { dataset: Record<string, string | undefined> };
  let dispatchEvent: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    searchFocus = vi.fn();
    searchSelect = vi.fn();
    fakeBody = { dataset: {} };
    dispatchEvent = vi.fn(() => false); // false means listener called preventDefault()

    globalThis.document = {
      body: fakeBody,
      querySelector: vi.fn((selector: string) => {
        if (selector.includes("Search")) {
          return { focus: searchFocus, select: searchSelect };
        }
        return null;
      }),
    } as unknown as Document;

    globalThis.window = {
      dispatchEvent,
    } as unknown as Window & typeof globalThis;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalDocument === undefined) {
      // @ts-expect-error restore undefined document in node test env
      delete globalThis.document;
    } else {
      globalThis.document = originalDocument;
    }
    if (originalWindow === undefined) {
      // @ts-expect-error restore undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("never intercepts Cmd+N or Ctrl+N so browser New Window and textarea Ctrl+N stay intact", () => {
    const navigate = vi.fn();
    const onCreateNew = vi.fn();
    const { handleKeyDown, dispose } = createKeyboardShortcutHandler({
      navigate,
      getOptions: () => ({ onCreateNew }),
    });

    const cmdN = makeKeyEvent({ key: "n", metaKey: true });
    handleKeyDown(cmdN);
    expect(cmdN.preventDefault).not.toHaveBeenCalled();
    expect(onCreateNew).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();

    const ctrlN = makeKeyEvent({
      key: "n",
      ctrlKey: true,
      target: { tagName: "TEXTAREA", isContentEditable: false } as unknown as EventTarget,
    });
    handleKeyDown(ctrlN);
    expect(ctrlN.preventDefault).not.toHaveBeenCalled();
    expect(onCreateNew).not.toHaveBeenCalled();
    dispose();
  });

  it("triggers create-new on plain 'c' outside inputs and respects all guards", () => {
    const navigate = vi.fn();
    const onCreateNew = vi.fn();
    const { handleKeyDown, dispose } = createKeyboardShortcutHandler({
      navigate,
      getOptions: () => ({ onCreateNew }),
    });

    const plainC = makeKeyEvent({ key: "c" });
    handleKeyDown(plainC);
    expect(plainC.preventDefault).toHaveBeenCalledTimes(1);
    expect(onCreateNew).toHaveBeenCalledTimes(1);

    // Ignored inside inputs, textareas, selects, contentEditable, with modifiers, repeat, IME, modal, or dragging
    const blockedEvents = [
      makeKeyEvent({ key: "c", target: { tagName: "INPUT" } as unknown as EventTarget }),
      makeKeyEvent({ key: "c", target: { tagName: "TEXTAREA" } as unknown as EventTarget }),
      makeKeyEvent({ key: "c", target: { tagName: "SELECT" } as unknown as EventTarget }),
      makeKeyEvent({
        key: "c",
        target: { tagName: "DIV", isContentEditable: true } as unknown as EventTarget,
      }),
      makeKeyEvent({ key: "c", metaKey: true }),
      makeKeyEvent({ key: "c", ctrlKey: true }),
      makeKeyEvent({ key: "c", altKey: true }),
      makeKeyEvent({ key: "C", shiftKey: true }),
      makeKeyEvent({ key: "c", repeat: true }),
      makeKeyEvent({ key: "c", isComposing: true }),
      makeKeyEvent({ key: "c", keyCode: 229 }),
    ];
    for (const ev of blockedEvents) {
      handleKeyDown(ev);
      expect(ev.preventDefault).not.toHaveBeenCalled();
    }
    expect(onCreateNew).toHaveBeenCalledTimes(1);

    // Blocked while Kanban drag is active
    fakeBody.dataset.kanbanDragging = "true";
    const duringDrag = makeKeyEvent({ key: "c" });
    handleKeyDown(duringDrag);
    expect(onCreateNew).toHaveBeenCalledTimes(1);
    delete fakeBody.dataset.kanbanDragging;

    // Blocked while modal overlay is open
    const overlayId = pushModalOverlay();
    const duringModal = makeKeyEvent({ key: "c" });
    handleKeyDown(duringModal);
    expect(onCreateNew).toHaveBeenCalledTimes(1);
    popModalOverlay(overlayId);

    // Dispatches CREATE_NEW_EVENT when no direct onCreateNew option is supplied
    const eventHandler = createKeyboardShortcutHandler({
      navigate,
      getOptions: () => ({}),
    });
    const broadcastC = makeKeyEvent({ key: "c" });
    eventHandler.handleKeyDown(broadcastC);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect((dispatchEvent.mock.calls[0][0] as CustomEvent).type).toBe(CREATE_NEW_EVENT);
    expect(broadcastC.preventDefault).toHaveBeenCalledTimes(1);

    eventHandler.dispose();
    dispose();
  });

  it("focuses the page search input on '/' outside inputs and on Cmd/Ctrl+K", () => {
    const navigate = vi.fn();
    const { handleKeyDown, dispose } = createKeyboardShortcutHandler({
      navigate,
      getOptions: () => ({}),
    });

    const slashEvent = makeKeyEvent({ key: "/" });
    handleKeyDown(slashEvent);
    expect(slashEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(searchFocus).toHaveBeenCalledTimes(1);
    expect(searchSelect).toHaveBeenCalledTimes(1);

    // '/' inside input must not hijack typing
    const slashInInput = makeKeyEvent({
      key: "/",
      target: { tagName: "INPUT" } as unknown as EventTarget,
    });
    handleKeyDown(slashInInput);
    expect(slashInInput.preventDefault).not.toHaveBeenCalled();
    expect(searchFocus).toHaveBeenCalledTimes(1);

    // Cmd/Ctrl+K still focuses search even from inside an input
    const cmdK = makeKeyEvent({
      key: "k",
      metaKey: true,
      target: { tagName: "TEXTAREA" } as unknown as EventTarget,
    });
    handleKeyDown(cmdK);
    expect(cmdK.preventDefault).toHaveBeenCalledTimes(1);
    expect(searchFocus).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("handles g-navigation chords cleanly and guards against repeat, Shift, IME, and Kanban dragging", () => {
    const navigate = vi.fn();
    const onCreateNew = vi.fn();
    const { handleKeyDown, dispose } = createKeyboardShortcutHandler({
      navigate,
      getOptions: () => ({ onCreateNew }),
    });

    // g -> c navigates to /chat instead of firing create-new
    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "c" }));
    expect(navigate).toHaveBeenCalledWith(ROUTES.CHAT);
    expect(onCreateNew).not.toHaveBeenCalled();

    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "t" }));
    expect(navigate).toHaveBeenCalledWith(ROUTES.TASKS);

    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "n" }));
    expect(navigate).toHaveBeenCalledWith(ROUTES.NOTES);

    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "g" }));
    expect(navigate).toHaveBeenCalledWith(ROUTES.GOALS);

    // Holding 'g' (e.repeat) must NOT trigger g -> g
    navigate.mockClear();
    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "g", repeat: true }));
    expect(navigate).not.toHaveBeenCalled();

    // Shift+G must NOT arm or complete a chord
    handleKeyDown(makeKeyEvent({ key: "G", shiftKey: true }));
    handleKeyDown(makeKeyEvent({ key: "t" }));
    expect(navigate).not.toHaveBeenCalled();

    // IME composing cancels chord
    handleKeyDown(makeKeyEvent({ key: "g" }));
    handleKeyDown(makeKeyEvent({ key: "t", isComposing: true }));
    handleKeyDown(makeKeyEvent({ key: "t" }));
    expect(navigate).not.toHaveBeenCalled();

    // Kanban dragging cancels chord
    handleKeyDown(makeKeyEvent({ key: "g" }));
    fakeBody.dataset.kanbanDragging = "true";
    handleKeyDown(makeKeyEvent({ key: "t" }));
    delete fakeBody.dataset.kanbanDragging;
    expect(navigate).not.toHaveBeenCalled();

    // Chord expires after 1000ms
    handleKeyDown(makeKeyEvent({ key: "g" }));
    vi.advanceTimersByTime(1000);
    handleKeyDown(makeKeyEvent({ key: "t" }));
    expect(navigate).not.toHaveBeenCalled();

    dispose();
  });
});
