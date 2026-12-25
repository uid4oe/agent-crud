import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { ToastType } from "../../components/feedback/Toast";
import { createUuid } from "../../lib/utils";
import { type ToastItem, ToastStateContext, useToastState } from "./toast-state-context";

export type { ToastItem };
// eslint-disable-next-line react-refresh/only-export-components
export { useToastState };

export interface ToastActionsContextValue {
  addToast: (message: string, type?: ToastType) => void;
  removeToast: (id: string) => void;
  pauseToast?: (id: string) => void;
  resumeToast?: (id: string) => void;
}

interface ToastTimerEntry {
  timeoutId: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number | null;
  paused: boolean;
}

const ToastActionsContext = createContext<ToastActionsContextValue | null>(null);

const TOAST_DURATION = 5000;
const MAX_ACTIVE_TOASTS = 4;

// eslint-disable-next-line react-refresh/only-export-components
export class ToastQueueController {
  private toasts: ToastItem[] = [];
  private readonly timers = new Map<string, ToastTimerEntry>();
  private readonly listeners = new Set<() => void>();
  private readonly durationMs: number;
  private readonly maxToasts: number;

  constructor(durationMs = TOAST_DURATION, maxToasts = MAX_ACTIVE_TOASTS) {
    this.durationMs = durationMs;
    this.maxToasts = maxToasts;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ToastItem[] => this.toasts;

  private emit(next: ToastItem[]): void {
    this.toasts = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private clearTimer(id: string): void {
    const entry = this.timers.get(id);
    if (entry?.timeoutId !== null && entry?.timeoutId !== undefined) {
      clearTimeout(entry.timeoutId);
    }
    this.timers.delete(id);
  }

  private schedule(id: string, delayMs: number): void {
    const existing = this.timers.get(id);
    if (existing?.timeoutId !== null && existing?.timeoutId !== undefined) {
      clearTimeout(existing.timeoutId);
    }

    const clampedDelay = Math.max(0, delayMs);
    const timeoutId = setTimeout(() => {
      this.timers.delete(id);
      const next = this.toasts.filter((t) => t.id !== id);
      if (next.length !== this.toasts.length) {
        this.emit(next);
      }
    }, clampedDelay);

    this.timers.set(id, {
      timeoutId,
      remainingMs: clampedDelay,
      startedAt: Date.now(),
      paused: false,
    });
  }

  removeToast = (id: string): void => {
    this.clearTimer(id);
    const next = this.toasts.filter((t) => t.id !== id);
    if (next.length !== this.toasts.length) {
      this.emit(next);
    }
  };

  addToast = (message: string, type: ToastType = "info"): void => {
    const duplicate = this.toasts.find((t) => t.message === message && t.type === type);
    if (duplicate) {
      const entry = this.timers.get(duplicate.id);
      if (entry?.paused) {
        entry.remainingMs = this.durationMs;
      } else {
        this.schedule(duplicate.id, this.durationMs);
      }
      return;
    }

    const id = createUuid();
    const next = [...this.toasts, { id, message, type }];
    while (next.length > this.maxToasts) {
      const evicted = next.shift();
      if (evicted) {
        this.clearTimer(evicted.id);
      }
    }

    this.emit(next);
    this.schedule(id, this.durationMs);
  };

  pauseToast = (id: string): void => {
    const entry = this.timers.get(id);
    if (!entry || entry.paused) return;
    if (entry.timeoutId !== null) {
      clearTimeout(entry.timeoutId);
    }
    const elapsed = entry.startedAt !== null ? Date.now() - entry.startedAt : 0;
    entry.remainingMs = Math.max(0, entry.remainingMs - elapsed);
    entry.timeoutId = null;
    entry.startedAt = null;
    entry.paused = true;
  };

  resumeToast = (id: string): void => {
    const entry = this.timers.get(id);
    if (!entry || !entry.paused) return;
    this.schedule(id, entry.remainingMs);
  };

  pauseAll(): void {
    for (const id of [...this.timers.keys()]) {
      this.pauseToast(id);
    }
  }

  resumeAll(): void {
    for (const toast of this.toasts) {
      const entry = this.timers.get(toast.id);
      if (!entry) {
        this.schedule(toast.id, this.durationMs);
      } else if (entry.paused) {
        this.schedule(toast.id, entry.remainingMs);
      }
    }
  }

  dispose(): void {
    for (const entry of this.timers.values()) {
      if (entry.timeoutId !== null) {
        clearTimeout(entry.timeoutId);
      }
    }
    this.timers.clear();
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [controller] = useState(() => new ToastQueueController());
  const toasts = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  useEffect(() => {
    controller.resumeAll();
    return () => {
      controller.pauseAll();
    };
  }, [controller]);

  const actionsValue = useMemo<ToastActionsContextValue>(
    () => ({
      addToast: controller.addToast,
      removeToast: controller.removeToast,
      pauseToast: controller.pauseToast,
      resumeToast: controller.resumeToast,
    }),
    [controller],
  );

  return (
    <ToastActionsContext.Provider value={actionsValue}>
      <ToastStateContext.Provider value={toasts}>{children}</ToastStateContext.Provider>
    </ToastActionsContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastActionsContextValue {
  const context = useContext(ToastActionsContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalToast(): ToastActionsContextValue | null {
  return useContext(ToastActionsContext);
}
