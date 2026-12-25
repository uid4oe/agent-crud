import { FileText, ListTodo, Play, Target } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { prefersReducedMotion } from "../../lib/dom";
import type { OverlayFocusTarget } from "../../lib/overlay";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { AgentIcon } from "./AgentIcon";
import { computeDemoIntroCountdown, DEFAULT_DEMO_INTRO_SECONDS } from "./demo-intro";

const DEMO_DOMAINS = [
  { label: "Tasks", icon: ListTodo, iconClassName: "text-blue-600" },
  { label: "Notes", icon: FileText, iconClassName: "text-violet-600" },
  { label: "Goals", icon: Target, iconClassName: "text-emerald-600" },
] as const;

interface DemoIntroModalProps {
  open: boolean;
  onStartDemo: () => void;
  onDismiss: () => void;
  autoStartSeconds?: number;
  fallbackFocus?: OverlayFocusTarget;
}

function DemoIntroModalBody({
  onStartDemo,
  onDismiss,
  autoStartSeconds,
  fallbackFocus,
}: Omit<DemoIntroModalProps, "open"> & { autoStartSeconds: number }) {
  const descriptionId = useId();
  const totalMs = Math.max(1000, Math.round(autoStartSeconds * 1000));
  const [secondsLeft, setSecondsLeft] = useState(
    () => computeDemoIntroCountdown(totalMs, totalMs).secondsLeft,
  );
  const [isPausedByVisibility, setIsPausedByVisibility] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const settledRef = useRef(false);
  const onStartDemoRef = useRef(onStartDemo);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onStartDemoRef.current = onStartDemo;
  }, [onStartDemo]);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const handleStart = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    onStartDemoRef.current();
  }, []);

  const handleDismiss = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    onDismissRef.current();
  }, []);

  useEffect(() => {
    let remaining = totalMs;
    let startedAt = Date.now();
    let hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (hidden) return;
      if (remaining <= 0) {
        handleStart();
        return;
      }
      startedAt = Date.now();
      const remainder = remaining % 1000;
      const delay = remainder === 0 ? Math.min(1000, remaining) : remainder;
      timer = setTimeout(() => {
        timer = null;
        if (hidden) return;
        const elapsed = Date.now() - startedAt;
        remaining = Math.max(0, remaining - elapsed);
        if (remaining === 0) {
          handleStart();
          return;
        }
        setSecondsLeft(computeDemoIntroCountdown(remaining, totalMs).secondsLeft);
        scheduleNext();
      }, delay);
    };

    const handleVisibilityChange = () => {
      const now = Date.now();
      if (document.visibilityState === "hidden") {
        if (!hidden) {
          clearTimer();
          remaining = Math.max(0, remaining - (now - startedAt));
          setSecondsLeft(computeDemoIntroCountdown(remaining, totalMs).secondsLeft);
          hidden = true;
          setIsPausedByVisibility(true);
        }
      } else if (hidden) {
        hidden = false;
        setIsPausedByVisibility(false);
        scheduleNext();
      }
    };

    scheduleNext();

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      clearTimer();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [totalMs, handleStart]);

  return (
    <Dialog
      open
      fallbackFocus={fallbackFocus}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleDismiss();
      }}
    >
      <DialogContent size="sm" aria-describedby={descriptionId}>
        <DialogHeader className="mb-4">
          <DialogTitle className="flex items-center gap-3 text-[22px] sm:text-[24px]">
            <div className="bg-surface p-2 rounded-full shrink-0">
              <AgentIcon className="h-5 w-5" />
            </div>
            <span>Agent CRUD Demo</span>
          </DialogTitle>
        </DialogHeader>

        <div
          id={descriptionId}
          className="space-y-3 text-[14.5px] leading-relaxed text-ink-secondary"
        >
          <p>
            A router agent delegates natural-language requests to specialized{" "}
            <strong className="font-medium text-ink">Tasks</strong>,{" "}
            <strong className="font-medium text-ink">Notes</strong>, and{" "}
            <strong className="font-medium text-ink">Goals</strong> agents while your workspace
            boards update live.
          </p>
          <p className="text-[13.5px] text-gray-500">
            Runs locally in your browser with sample data — pause, skip, or take over anytime.
            <span className="sr-only">
              {" "}
              The walkthrough starts automatically in {autoStartSeconds} seconds unless dismissed.
            </span>
          </p>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {DEMO_DOMAINS.map(({ label, icon: Icon, iconClassName }) => (
            <div
              key={label}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-surface/75 text-xs font-medium text-ink"
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${iconClassName}`} aria-hidden="true" />
              <span>{label}</span>
            </div>
          ))}
        </div>

        <div className="mt-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>Starting guided walkthrough automatically</span>
            <span className="font-mono tabular-nums text-gray-600">{secondsLeft}s</span>
          </div>
          <div className="h-1 bg-gray-100 rounded-full overflow-hidden" aria-hidden="true">
            <div
              className="h-full w-full origin-left bg-gray-800 rounded-full"
              style={
                prefersReducedMotion()
                  ? {
                      transform: `scaleX(${Math.max(0, Math.min(1, secondsLeft / autoStartSeconds))})`,
                    }
                  : {
                      animation: `demo-intro-countdown ${totalMs}ms linear forwards`,
                      animationPlayState: isPausedByVisibility ? "paused" : "running",
                    }
              }
            />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2.5 mt-6">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDismiss}
            className="w-full sm:w-auto"
          >
            Explore on my own
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleStart}
            className="w-full sm:w-auto gap-1.5"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Start Demo</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DemoIntroModal({
  open,
  onStartDemo,
  onDismiss,
  autoStartSeconds = DEFAULT_DEMO_INTRO_SECONDS,
  fallbackFocus,
}: DemoIntroModalProps) {
  if (!open) return null;

  return (
    <DemoIntroModalBody
      onStartDemo={onStartDemo}
      onDismiss={onDismiss}
      autoStartSeconds={autoStartSeconds}
      fallbackFocus={fallbackFocus}
    />
  );
}
