import { FileText, ListTodo, Target, X } from "lucide-react";
import { useId, useRef } from "react";
import { cn } from "../../lib/utils";
import { resolveChatFallbackFocus } from "./chat-focus";
import { type PanelDomain, useEntityPanel } from "./EntityPanelContext";
import { PanelGoalsView } from "./PanelGoalsView";
import { PanelNotesView } from "./PanelNotesView";
import { PanelTasksView } from "./PanelTasksView";

const TABS: { domain: PanelDomain; label: string; icon: typeof ListTodo }[] = [
  { domain: "tasks", label: "Tasks", icon: ListTodo },
  { domain: "notes", label: "Notes", icon: FileText },
  { domain: "goals", label: "Goals", icon: Target },
];

interface EntityPanelContentProps {
  headerClassName?: string;
  bodyClassName?: string;
}

export function EntityPanelContent({
  headerClassName = "px-4 pt-3.5 pb-2",
  bodyClassName,
}: EntityPanelContentProps) {
  const idPrefix = useId();
  const { activeDomain, closePanel, setDomain } = useEntityPanel();
  const tabRefs = useRef<Partial<Record<PanelDomain, HTMLButtonElement | null>>>({});
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  if (!activeDomain) return null;

  const handleClose = () => {
    const insideDialog = Boolean(closeButtonRef.current?.closest('[role="dialog"]'));
    closePanel();
    if (!insideDialog && typeof document !== "undefined") {
      const moveFocus = () => {
        const target = resolveChatFallbackFocus();
        if (!target) return;
        if (target.tagName === "MAIN" && !target.hasAttribute("tabindex")) {
          target.setAttribute("tabindex", "-1");
        }
        target.focus();
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(moveFocus);
      } else {
        moveFocus();
      }
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextDomain = TABS[nextIdx].domain;
      setDomain(nextDomain);
      tabRefs.current[nextDomain]?.focus();
    }
  };

  return (
    <>
      <div className={cn("flex items-center justify-between gap-1.5 shrink-0", headerClassName)}>
        <div
          role="tablist"
          aria-label="Workspace domains"
          className="flex items-center gap-0.5 lg:gap-1 bg-gray-100 rounded-full p-0.5 min-w-0 max-w-full overflow-x-auto scrollbar-hide"
        >
          {TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = activeDomain === tab.domain;
            return (
              <button
                key={tab.domain}
                ref={(el) => {
                  tabRefs.current[tab.domain] = el;
                }}
                id={`${idPrefix}-tab-${tab.domain}`}
                type="button"
                role="tab"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                aria-controls={selected ? `${idPrefix}-panel-${tab.domain}` : undefined}
                onClick={() => setDomain(tab.domain)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={cn(
                  "flex items-center gap-1 lg:gap-1.5 px-2.5 lg:px-3 py-1.5 min-h-[44px] [@media(pointer:fine)]:min-h-[32px] rounded-full text-xs lg:text-sm font-medium transition-[background-color,color,box-shadow] duration-200 whitespace-nowrap shrink-0",
                  selected ? "bg-white text-ink shadow-sm" : "text-ink-faded hover:text-ink",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={handleClose}
          aria-label="Close panel"
          className="h-11 w-11 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-8 inline-flex items-center justify-center rounded-full hover:bg-black/5 text-gray-500 hover:text-gray-700 transition-[background-color,color,transform] duration-150 active:scale-90 shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        id={`${idPrefix}-panel-${activeDomain}`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-${activeDomain}`}
        className={cn("flex-1 overflow-hidden", bodyClassName)}
      >
        {activeDomain === "tasks" && <PanelTasksView />}
        {activeDomain === "notes" && <PanelNotesView />}
        {activeDomain === "goals" && <PanelGoalsView />}
      </div>
    </>
  );
}
