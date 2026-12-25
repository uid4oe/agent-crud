import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { env } from "../../config";
import { subscribeDemoStoreReset } from "../../demo/demo-store";
import { escapeCssAttr, findScrollContainer, getScrollBehavior } from "../../lib/dom";

export type PanelDomain = "tasks" | "notes" | "goals";

// eslint-disable-next-line react-refresh/only-export-components
export function resolveNextFilteredEntityIds(
  current: Partial<Record<PanelDomain, string[]>> | null,
  nextDomain: PanelDomain,
): Partial<Record<PanelDomain, string[]>> | null {
  if (current && (current[nextDomain]?.length ?? 0) > 0) {
    return current;
  }
  return null;
}

export interface EntityPanelActions {
  openPanel: (domain: PanelDomain) => void;
  closePanel: () => void;
  setDomain: (domain: PanelDomain) => void;
  highlightEntity: (entityId: string, onNotFound?: () => void) => void;
  clearHighlight: () => void;
  setFilteredEntityIds: (ids: Partial<Record<PanelDomain, string[]>> | null) => void;
  clearFilter: () => void;
}

export interface EntityPanelState extends EntityPanelActions {
  isOpen: boolean;
  activeDomain: PanelDomain | null;
  filteredEntityIds: Partial<Record<PanelDomain, string[]>> | null;
}

const EntityPanelContext = createContext<EntityPanelState | null>(null);
const EntityPanelActionsContext = createContext<EntityPanelActions | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useEntityPanel(): EntityPanelState {
  const ctx = useContext(EntityPanelContext);
  if (!ctx) throw new Error("useEntityPanel must be used within EntityPanelProvider");
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEntityPanelActions(): EntityPanelActions {
  const ctx = useContext(EntityPanelActionsContext);
  if (!ctx) throw new Error("useEntityPanelActions must be used within EntityPanelProvider");
  return ctx;
}

const HIGHLIGHT_DURATION_MS = 2200;
const POLL_INTERVAL_MS = 80;
const MAX_POLL_DURATION_MS = 1600;

function scrollEntityIntoView(el: Element): void {
  if (!el.isConnected) return;

  const behavior = getScrollBehavior();
  const scrollContainer = findScrollContainer(
    el instanceof HTMLElement ? el : el.parentElement,
    '[data-panel-scroll="true"]',
  );

  if (scrollContainer) {
    const containerRect = scrollContainer.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const elTopInContainer = elRect.top - containerRect.top + scrollContainer.scrollTop;
    const targetTop = elTopInContainer - (scrollContainer.clientHeight - elRect.height) / 2;
    const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    const clampedTop = Math.min(Math.max(0, targetTop), maxScrollTop);

    if (typeof scrollContainer.scrollTo === "function") {
      scrollContainer.scrollTo({ top: clampedTop, behavior });
    } else {
      scrollContainer.scrollTop = clampedTop;
    }
    return;
  }

  if (typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ behavior, block: "center" });
  }
}

export function EntityPanelProvider({
  children,
  initialDomain = null,
  initialFilteredEntityIds = null,
}: {
  children: ReactNode;
  initialDomain?: PanelDomain | null;
  initialFilteredEntityIds?: Partial<Record<PanelDomain, string[]>> | null;
}) {
  const [isOpen, setIsOpen] = useState(Boolean(initialDomain));
  const [activeDomain, setActiveDomain] = useState<PanelDomain | null>(initialDomain);
  const [filteredEntityIds, setFilteredEntityIds] = useState<Partial<
    Record<PanelDomain, string[]>
  > | null>(initialFilteredEntityIds);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const prevHighlightElRef = useRef<Element | null>(null);

  const clearHighlight = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (scrollRafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    if (prevHighlightElRef.current) {
      prevHighlightElRef.current.removeAttribute("data-entity-highlight");
      prevHighlightElRef.current = null;
    }
  }, []);

  const clearFilter = useCallback(() => {
    setFilteredEntityIds(null);
  }, []);

  const openPanel = useCallback((domain: PanelDomain) => {
    setActiveDomain(domain);
    setIsOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    clearHighlight();
    setIsOpen(false);
    clearFilter();
  }, [clearFilter, clearHighlight]);

  const setDomain = useCallback(
    (domain: PanelDomain) => {
      clearHighlight();
      setActiveDomain(domain);
      setFilteredEntityIds((prev) => resolveNextFilteredEntityIds(prev, domain));
    },
    [clearHighlight],
  );

  const highlightEntity = useCallback(
    (entityId: string, onNotFound?: () => void) => {
      clearHighlight();

      const selector = `[data-entity-id="${escapeCssAttr(entityId)}"]`;
      const startedAt = Date.now();

      const applyHighlight = (el: Element) => {
        if (typeof requestAnimationFrame === "function") {
          scrollRafRef.current = requestAnimationFrame(() => {
            scrollRafRef.current = null;
            scrollEntityIntoView(el);
          });
        } else {
          scrollEntityIntoView(el);
        }

        el.setAttribute("data-entity-highlight", "true");
        prevHighlightElRef.current = el;

        highlightTimerRef.current = setTimeout(() => {
          el.removeAttribute("data-entity-highlight");
          prevHighlightElRef.current = null;
          highlightTimerRef.current = null;
        }, HIGHLIGHT_DURATION_MS);
      };

      const checkDom = () => {
        const el = document.querySelector(selector);
        if (el) {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          applyHighlight(el);
          return true;
        }
        if (Date.now() - startedAt >= MAX_POLL_DURATION_MS && pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          onNotFound?.();
        }
        return false;
      };

      if (!checkDom()) {
        pollTimerRef.current = setInterval(checkDom, POLL_INTERVAL_MS);
      }
    },
    [clearHighlight],
  );

  useEffect(() => {
    if (!env.DEMO_MODE) return;
    return subscribeDemoStoreReset(() => {
      clearHighlight();
      setIsOpen(false);
      setActiveDomain(null);
      setFilteredEntityIds(null);
    });
  }, [clearHighlight]);

  useEffect(() => clearHighlight, [clearHighlight]);

  const actions = useMemo<EntityPanelActions>(
    () => ({
      openPanel,
      closePanel,
      setDomain,
      highlightEntity,
      clearHighlight,
      setFilteredEntityIds,
      clearFilter,
    }),
    [openPanel, closePanel, setDomain, highlightEntity, clearHighlight, clearFilter],
  );

  const value = useMemo<EntityPanelState>(
    () => ({
      isOpen,
      activeDomain,
      filteredEntityIds,
      ...actions,
    }),
    [isOpen, activeDomain, filteredEntityIds, actions],
  );

  return (
    <EntityPanelActionsContext.Provider value={actions}>
      <EntityPanelContext.Provider value={value}>{children}</EntityPanelContext.Provider>
    </EntityPanelActionsContext.Provider>
  );
}
