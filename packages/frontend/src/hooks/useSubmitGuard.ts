import { useCallback, useEffect, useLayoutEffect, useState } from "react";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export class SubmitGuardController {
  private submitting = false;
  private isLoading = false;
  private unlockTimer: ReturnType<typeof setTimeout> | null = null;

  get isSubmitting(): boolean {
    return this.submitting;
  }

  setLoading(isLoading: boolean): void {
    this.isLoading = isLoading;
  }

  syncReset(open: boolean, isLoading: boolean): void {
    this.isLoading = isLoading;
    if (!open || !isLoading) {
      if (!open) {
        this.clearTimer();
      }
      this.submitting = false;
    }
  }

  private clearTimer(): void {
    if (this.unlockTimer !== null) {
      clearTimeout(this.unlockTimer);
      this.unlockTimer = null;
    }
  }

  run<T>(action: () => T | Promise<T>): void {
    if (this.isLoading || this.submitting) return;
    this.submitting = true;
    try {
      const result: unknown = action();
      if (result && typeof (result as Promise<unknown>).then === "function") {
        const unlock = () => {
          this.submitting = false;
        };
        void (result as Promise<unknown>).then(unlock, unlock);
      } else {
        this.clearTimer();
        this.unlockTimer = setTimeout(() => {
          this.unlockTimer = null;
          if (!this.isLoading) {
            this.submitting = false;
          }
        }, 0);
      }
    } catch (err) {
      this.submitting = false;
      throw err;
    }
  }

  dispose(): void {
    this.clearTimer();
    this.submitting = false;
  }
}

export interface UseSubmitGuardOptions {
  open: boolean;
  isLoading?: boolean;
}

export function useSubmitGuard({ open, isLoading = false }: UseSubmitGuardOptions) {
  const [controller] = useState(() => new SubmitGuardController());

  useIsomorphicLayoutEffect(() => {
    controller.setLoading(Boolean(isLoading));
  }, [controller, isLoading]);

  useEffect(() => {
    controller.syncReset(open, Boolean(isLoading));
  }, [controller, open, isLoading]);

  useEffect(() => {
    return () => {
      controller.dispose();
    };
  }, [controller]);

  return useCallback(
    <T>(action: () => T | Promise<T>): void => {
      controller.run(action);
    },
    [controller],
  );
}
