import { Pause, Play, SkipForward, Square } from "lucide-react";
import { memo, useEffect, useRef } from "react";
import { hasOpenModalOverlay } from "../../lib/overlay";
import { cn } from "../../lib/utils";

interface DemoControllerProps {
  isActive: boolean;
  isPaused: boolean;
  currentStep: number;
  totalSteps: number;
  currentPrompt: { label: string } | null;
  disableSkip?: boolean;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onSkip: () => void;
}

export const DemoTriggerButton = memo(function DemoTriggerButton({
  disabled = false,
  onStart,
  onPreload,
}: {
  disabled?: boolean;
  onStart: () => void;
  onPreload?: () => void;
}) {
  return (
    <button
      type="button"
      data-demo-trigger=""
      onClick={onStart}
      onPointerEnter={onPreload}
      onFocus={onPreload}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-[32px] bg-surface text-ink-secondary hover:bg-surface-hover hover:text-ink rounded-full border border-transparent transition-colors duration-150 text-xs font-medium active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none"
    >
      <Play className="h-3 w-3" aria-hidden="true" />
      <span>Auto Demo</span>
    </button>
  );
});

export const DemoController = memo(function DemoController({
  isActive,
  isPaused,
  currentStep,
  totalSteps,
  currentPrompt,
  disableSkip = false,
  onStop,
  onPause,
  onResume,
  onSkip,
}: DemoControllerProps) {
  const pauseButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isActive || typeof document === "undefined") return;
    const focusPauseButton = () => {
      if (hasOpenModalOverlay()) return;
      const active = document.activeElement;
      if (active === null || active === document.body || active === document.documentElement) {
        pauseButtonRef.current?.focus();
      }
    };
    if (typeof requestAnimationFrame === "function") {
      const rafId = requestAnimationFrame(focusPauseButton);
      return () => cancelAnimationFrame(rafId);
    }
    focusPauseButton();
  }, [isActive]);

  if (!isActive) return null;

  const progressText = currentPrompt
    ? `Step ${currentStep + 1} of ${totalSteps}: ${currentPrompt.label}`
    : `Step ${currentStep + 1} of ${totalSteps}`;
  const liveStatusText = isPaused
    ? `Auto Demo paused. ${progressText}`
    : `Auto Demo. ${progressText}`;
  const progressScale = Math.min(1, Math.max(0, (currentStep + 1) / Math.max(1, totalSteps)));

  return (
    <div
      role="region"
      aria-label="Auto Demo controls"
      className="fixed inset-x-4 bottom-20 md:inset-x-auto md:bottom-6 md:right-6 z-40 flex flex-col items-end gap-2 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] md:pl-0 md:pb-0 pointer-events-none"
    >
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveStatusText}
      </span>
      <div className="pointer-events-auto bg-white/95 backdrop-blur-sm rounded-2xl shadow-lg border border-gray-200/90 px-4 py-3 w-full md:w-[280px] max-w-[calc(100vw-2rem)]">
        <div className="flex items-center gap-3 mb-2">
          <span className="text-xs font-mono tabular-nums text-gray-500 shrink-0">
            {currentStep + 1}/{totalSteps}
          </span>
          <div
            role="progressbar"
            aria-label="Auto Demo progress"
            aria-valuenow={currentStep + 1}
            aria-valuemin={1}
            aria-valuemax={totalSteps}
            aria-valuetext={progressText}
            className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden"
          >
            <div
              className="h-full w-full origin-left bg-gray-800 rounded-full transition-transform duration-300 ease-out"
              style={{
                transform: `scaleX(${progressScale})`,
              }}
            />
          </div>
          {isPaused && (
            <span className="text-[10px] font-medium text-ink-faded bg-surface border border-gray-200 rounded-full px-1.5 py-0.5 shrink-0">
              Paused
            </span>
          )}
        </div>

        {currentPrompt && (
          <p className="text-sm font-medium text-ink truncate">{currentPrompt.label}</p>
        )}

        <div className="flex items-center gap-1 mt-2.5">
          <button
            ref={pauseButtonRef}
            type="button"
            data-demo-pause=""
            onClick={isPaused ? onResume : onPause}
            aria-label={isPaused ? "Resume demo" : "Pause demo"}
            className={cn(
              "h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-lg transition-colors active:scale-95",
              isPaused
                ? "bg-ink text-white hover:bg-ink-hover"
                : "-ml-1.5 hover:bg-gray-100 text-gray-600 hover:text-ink",
            )}
            title={isPaused ? "Resume" : "Pause"}
          >
            {isPaused ? (
              <Play className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onSkip}
            disabled={disableSkip}
            aria-label="Skip to next demo step"
            className="h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-600 hover:text-ink transition-colors active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Skip to next"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onStop}
            aria-label="Stop demo"
            className="-mr-1.5 h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-lg hover:bg-red-50 text-gray-500 hover:text-red-600 transition-colors active:scale-95 ml-auto"
            title="Stop demo"
          >
            <Square className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
