import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ROUTES } from "../config";
import { hasOpenModalOverlay } from "../lib/overlay";
import { withPreservedDemoParam } from "../lib/url-state";

export const CREATE_NEW_EVENT = "agent-crud:shortcut:create-new";

export interface KeyboardShortcutOptions {
  onCreateNew?: () => void;
}

function focusPageSearchInput(): boolean {
  if (typeof document === "undefined") return false;
  const searchInput =
    document.querySelector<HTMLInputElement>(
      'main input[type="search"], main input[placeholder*="Search"]',
    ) ??
    document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search"]');
  if (!searchInput) return false;
  searchInput.focus();
  searchInput.select();
  return true;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return (
    el?.tagName === "INPUT" ||
    el?.tagName === "TEXTAREA" ||
    el?.tagName === "SELECT" ||
    Boolean(el?.isContentEditable)
  );
}

export function createKeyboardShortcutHandler(params: {
  navigate: (route: string) => void;
  getOptions: () => KeyboardShortcutOptions;
}) {
  let awaitingGoTarget = false;
  let chordTimer: ReturnType<typeof setTimeout> | null = null;

  const resetChord = () => {
    awaitingGoTarget = false;
    if (chordTimer !== null) {
      clearTimeout(chordTimer);
      chordTimer = null;
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (
      hasOpenModalOverlay() ||
      (typeof document !== "undefined" && document.body?.dataset?.kanbanDragging === "true")
    ) {
      resetChord();
      return;
    }

    if (e.isComposing || e.keyCode === 229) {
      resetChord();
      return;
    }

    const isMod = e.metaKey || e.ctrlKey;
    const isInput = isEditableTarget(e.target);

    // Cmd/Ctrl+K: Focus search input on current page
    if (isMod && e.key.toLowerCase() === "k" && !e.altKey && !e.shiftKey && !e.repeat) {
      resetChord();
      if (focusPageSearchInput()) {
        e.preventDefault();
      }
      return;
    }

    if (e.key === "Escape" || isInput || isMod || e.altKey || e.shiftKey || e.repeat) {
      resetChord();
      return;
    }

    const key = e.key.toLowerCase();

    if (awaitingGoTarget) {
      resetChord();
      switch (key) {
        case "c":
          e.preventDefault();
          params.navigate(ROUTES.CHAT);
          return;
        case "t":
          e.preventDefault();
          params.navigate(ROUTES.TASKS);
          return;
        case "n":
          e.preventDefault();
          params.navigate(ROUTES.NOTES);
          return;
        case "g":
          e.preventDefault();
          params.navigate(ROUTES.GOALS);
          return;
        default:
          return;
      }
    }

    if (key === "g") {
      awaitingGoTarget = true;
      chordTimer = setTimeout(resetChord, 1000);
      return;
    }

    if (key === "c") {
      const options = params.getOptions();
      if (options.onCreateNew) {
        e.preventDefault();
        options.onCreateNew();
        return;
      }
      if (typeof window !== "undefined") {
        const customEvent = new CustomEvent(CREATE_NEW_EVENT, { cancelable: true });
        const wasHandled = !window.dispatchEvent(customEvent);
        if (wasHandled) {
          e.preventDefault();
        }
      }
      return;
    }

    if (e.key === "/") {
      if (focusPageSearchInput()) {
        e.preventDefault();
      }
    }
  };

  return { handleKeyDown, dispose: resetChord };
}

export function useCreateNewShortcut(handler: () => void) {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = (event: Event) => {
      event.preventDefault();
      handlerRef.current();
    };
    window.addEventListener(CREATE_NEW_EVENT, listener);
    return () => window.removeEventListener(CREATE_NEW_EVENT, listener);
  }, []);
}

export function useKeyboardShortcuts(options: KeyboardShortcutOptions = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const optionsRef = useRef(options);
  const searchRef = useRef(location.search);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    searchRef.current = location.search;
  }, [location.search]);

  useEffect(() => {
    const { handleKeyDown, dispose } = createKeyboardShortcutHandler({
      navigate: (route) => navigate(withPreservedDemoParam(route, searchRef.current)),
      getOptions: () => optionsRef.current,
    });

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      dispose();
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [navigate]);
}
