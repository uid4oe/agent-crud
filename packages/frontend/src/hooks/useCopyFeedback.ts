import { useEffect, useState, useSyncExternalStore } from "react";
import { copyTextToClipboard } from "../lib/utils";

export type CopyStatus = "idle" | "copied" | "failed";

export interface CopyFeedbackControllerOptions {
  timeoutMs?: number;
  copyFn?: (text: string) => Promise<boolean>;
  onError?: () => void;
}

export class CopyFeedbackController {
  private status: CopyStatus = "idle";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;
  private timeoutMs: number;
  private readonly copyFn: (text: string) => Promise<boolean>;
  private onError?: () => void;
  private readonly listeners = new Set<() => void>();

  constructor(options: CopyFeedbackControllerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.copyFn = options.copyFn ?? copyTextToClipboard;
    this.onError = options.onError;
  }

  configure(options: { timeoutMs?: number; onError?: () => void }): void {
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.onError = options.onError;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CopyStatus => this.status;

  private emit(next: CopyStatus): void {
    if (next === this.status) return;
    this.status = next;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  copy = async (text: string): Promise<boolean> => {
    const seq = ++this.generation;
    const ok = await this.copyFn(text);
    if (this.disposed || seq !== this.generation) {
      return ok;
    }

    this.clearTimer();
    this.emit(ok ? "copied" : "failed");
    if (!ok) {
      this.onError?.();
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.disposed && seq === this.generation) {
        this.emit("idle");
      }
    }, this.timeoutMs);

    return ok;
  };

  reset = (): void => {
    this.generation += 1;
    this.clearTimer();
    this.emit("idle");
  };

  activate(): void {
    this.disposed = false;
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.clearTimer();
  }
}

export interface UseCopyFeedbackOptions {
  timeoutMs?: number;
  onError?: () => void;
}

export function useCopyFeedback(options: UseCopyFeedbackOptions = {}) {
  const { timeoutMs = 2000, onError } = options;
  const [controller] = useState(() => new CopyFeedbackController({ timeoutMs, onError }));

  useEffect(() => {
    controller.configure({ timeoutMs, onError });
  }, [controller, timeoutMs, onError]);

  useEffect(() => {
    controller.activate();
    return () => {
      controller.dispose();
    };
  }, [controller]);

  const status = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  return {
    status,
    copied: status === "copied",
    copy: controller.copy,
    reset: controller.reset,
  };
}
