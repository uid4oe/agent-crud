import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  type DraggableAttributes,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { SyntheticListenerMap } from "@dnd-kit/core/dist/hooks/utilities";
import { GripVertical, Inbox } from "lucide-react";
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
import { escapeCssAttr } from "../../lib/dom";
import { isBlockedByModalOverlay } from "../../lib/overlay";
import { cn } from "../../lib/utils";
import { createKanbanCoordinateGetter, kanbanCollisionDetection } from "./kanban-keyboard";

export interface KanbanColumn<T extends string = string> {
  key: T;
  label: string;
  emptyText: string;
  color: string;
}

interface DragHandleContextValue {
  attributes: DraggableAttributes;
  listeners: SyntheticListenerMap | undefined;
  disabled: boolean;
}

const DragHandleContext = createContext<DragHandleContextValue | null>(null);

export function KanbanDragHandle({ label = "Drag to move" }: { label?: string }) {
  const ctx = useContext(DragHandleContext);
  if (!ctx || ctx.disabled) return null;

  return (
    <button
      type="button"
      data-kanban-drag-handle=""
      aria-label={label}
      {...ctx.attributes}
      aria-roledescription="draggable item"
      {...ctx.listeners}
      className="touch-none h-11 w-11 [@media(pointer:fine)]:h-6 [@media(pointer:fine)]:w-6 inline-flex items-center justify-center rounded-full text-gray-500 hover:text-gray-700 hover:bg-surface cursor-grab active:cursor-grabbing transition-colors duration-150 shrink-0 focus-visible:opacity-100"
      title={label}
    >
      <GripVertical className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

interface KanbanBoardProps<TItem, TColumn extends string> {
  items: TItem[];
  columns: KanbanColumn<TColumn>[];
  getColumnKey: (item: TItem) => TColumn;
  renderItem: (item: TItem) => ReactNode;
  getItemKey: (item: TItem) => string;
  getItemLabel?: (item: TItem) => string;
  onItemMoved?: (item: TItem, fromColumn: TColumn, toColumn: TColumn) => void;
  layout?: "columns" | "rows";
  compact?: boolean;
}

function DraggableItem<TColumn extends string>({
  id,
  columnKey,
  disabled,
  index = 0,
  children,
}: {
  id: string;
  columnKey: TColumn;
  disabled: boolean;
  index?: number;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id,
    data: { columnKey },
    disabled,
  });

  const delay = Math.min(index * 50, 350);
  const handleValue = useMemo(
    () => ({ attributes, listeners, disabled }),
    [attributes, listeners, disabled],
  );

  return (
    <DragHandleContext.Provider value={handleValue}>
      <div
        ref={setNodeRef}
        data-entity-id={id}
        className={cn(
          "transition-opacity duration-200 animate-card-in min-w-0",
          isDragging && "opacity-30",
        )}
        style={{ "--card-delay": `${delay}ms` } as React.CSSProperties}
      >
        {children}
      </div>
    </DragHandleContext.Provider>
  );
}

function DroppableColumn({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        className,
        "transition-[background-color,border-color,box-shadow] duration-200 min-w-0",
        isOver && "ring-2 ring-purple-400/70 ring-inset bg-purple-50/40",
      )}
    >
      {children}
    </div>
  );
}

export function KanbanBoard<TItem, TColumn extends string>({
  items,
  columns,
  getColumnKey,
  renderItem,
  getItemKey,
  getItemLabel,
  onItemMoved,
  layout = "columns",
  compact = false,
}: KanbanBoardProps<TItem, TColumn>) {
  const [activeItem, setActiveItem] = useState<TItem | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const boardRef = useRef<HTMLDivElement>(null);
  const prevColumnByIdRef = useRef<Map<string, TColumn>>(new Map());
  const pendingFocusRestoreRef = useRef<{
    id: string;
    prefer: "select" | "handle" | "trigger";
    triggerKey?: string;
  } | null>(null);
  const pendingFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextPoliteAnnouncementIdRef = useRef<string | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const clearPendingFocusRestore = useCallback(() => {
    pendingFocusRestoreRef.current = null;
    if (pendingFocusTimerRef.current !== null) {
      clearTimeout(pendingFocusTimerRef.current);
      pendingFocusTimerRef.current = null;
    }
  }, []);

  const schedulePendingFocusRestore = useCallback(
    (request: { id: string; prefer: "select" | "handle" | "trigger"; triggerKey?: string }) => {
      clearPendingFocusRestore();
      pendingFocusRestoreRef.current = request;
      pendingFocusTimerRef.current = setTimeout(() => {
        pendingFocusRestoreRef.current = null;
        if (suppressNextPoliteAnnouncementIdRef.current === request.id) {
          suppressNextPoliteAnnouncementIdRef.current = null;
        }
        pendingFocusTimerRef.current = null;
      }, 1500);
    },
    [clearPendingFocusRestore],
  );

  // Signal active Kanban drag to global keyboard shortcuts so chords never fire mid-drag
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (activeItem) {
      document.body.dataset.kanbanDragging = "true";
    } else {
      delete document.body.dataset.kanbanDragging;
    }
    return () => {
      delete document.body.dataset.kanbanDragging;
    };
  }, [activeItem]);

  const isDraggable = !!onItemMoved;

  const columnKeys = useMemo(() => columns.map((c) => c.key), [columns]);
  const columnKeySet = useMemo(() => new Set(columnKeys), [columnKeys]);
  const columnLabelMap = useMemo(() => new Map(columns.map((c) => [c.key, c.label])), [columns]);

  const coordinateGetter = useMemo(
    () => createKanbanCoordinateGetter(columnKeys, layout),
    [columnKeys, layout],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );

  const itemMap = useMemo(
    () => new Map(items.map((item) => [getItemKey(item), item])),
    [items, getItemKey],
  );

  const itemsByColumn = useMemo(() => {
    const grouped = new Map<TColumn, TItem[]>();
    for (const col of columns) {
      grouped.set(col.key, []);
    }
    for (const item of items) {
      const bucket = grouped.get(getColumnKey(item));
      if (bucket) {
        bucket.push(item);
      }
    }
    return grouped;
  }, [items, columns, getColumnKey]);

  const resolveItemLabel = useCallback(
    (item: TItem | undefined, fallbackId: string): string => {
      if (!item) return fallbackId;
      return getItemLabel ? getItemLabel(item) : fallbackId;
    },
    [getItemLabel],
  );

  // Cancel any pending announcement/focus-restore frame or expiry timer on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      clearPendingFocusRestore();
      suppressNextPoliteAnnouncementIdRef.current = null;
    };
  }, [clearPendingFocusRestore]);

  // Track cross-column transitions for polite announcements and board-initiated focus restore
  useEffect(() => {
    const prevMap = prevColumnByIdRef.current;
    const nextMap = new Map<string, TColumn>();
    let movedEntry: { id: string; label: string; toLabel: string } | null = null;

    for (const item of items) {
      const id = getItemKey(item);
      const col = getColumnKey(item);
      nextMap.set(id, col);

      const prevCol = prevMap.get(id);
      if (prevCol && prevCol !== col) {
        movedEntry = {
          id,
          label: resolveItemLabel(item, id),
          toLabel: columnLabelMap.get(col) ?? col,
        };
      }
    }

    prevColumnByIdRef.current = nextMap;

    if (movedEntry) {
      const { id: targetId, label: movedLabel, toLabel } = movedEntry;
      const focusRequest = pendingFocusRestoreRef.current;
      const restorePrefer =
        focusRequest && focusRequest.id === targetId ? focusRequest.prefer : null;
      const restoreTriggerKey =
        focusRequest && focusRequest.id === targetId ? focusRequest.triggerKey : undefined;
      if (restorePrefer) {
        clearPendingFocusRestore();
      }

      const suppressPolite = suppressNextPoliteAnnouncementIdRef.current === targetId;
      if (suppressPolite) {
        suppressNextPoliteAnnouncementIdRef.current = null;
      }

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }

      // Schedule outside synchronous render; kept in a ref so immediate refetch invalidation
      // does not cancel the announcement or focus restoration.
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (!suppressPolite) {
          setAnnouncement(`Moved "${movedLabel}" to ${toLabel}.`);
        }

        // Only restore focus for moves initiated from within this board (never steal focus from overlays above it)
        if (!restorePrefer || isBlockedByModalOverlay(boardRef.current)) return;

        const container = boardRef.current;
        if (!container) return;
        const card = container.querySelector<HTMLElement>(
          `[data-entity-id="${escapeCssAttr(targetId)}"]`,
        );
        if (!card) return;
        const triggerSelector = restoreTriggerKey
          ? `[data-kanban-column-trigger="${escapeCssAttr(restoreTriggerKey)}"]`
          : "[data-kanban-column-trigger]";
        const focusTarget =
          restorePrefer === "handle"
            ? (card.querySelector<HTMLElement>("[data-kanban-drag-handle]") ??
              card.querySelector<HTMLElement>("select, button"))
            : restorePrefer === "trigger"
              ? (card.querySelector<HTMLElement>(triggerSelector) ??
                card.querySelector<HTMLElement>("[data-kanban-column-trigger]") ??
                card.querySelector<HTMLElement>("select, button"))
              : (card.querySelector<HTMLElement>("select") ??
                card.querySelector<HTMLElement>("[data-kanban-drag-handle], button"));
        if (focusTarget && document.activeElement !== focusTarget) {
          focusTarget.focus();
        }
      });
    }
  }, [items, getItemKey, getColumnKey, columnLabelMap, resolveItemLabel, clearPendingFocusRestore]);

  const announcements: Announcements = useMemo(() => {
    const directionInstruction =
      layout === "rows"
        ? "Use up and down arrow keys to move between rows"
        : "Use left and right arrow keys to move between columns";
    const containerNoun = layout === "rows" ? "row" : "column";

    return {
      onDragStart({ active }) {
        const id = String(active.id);
        const label = resolveItemLabel(itemMap.get(id), id);
        return `Picked up "${label}". ${directionInstruction}, Space or Enter to drop, Escape to cancel.`;
      },
      onDragOver({ active, over }) {
        const id = String(active.id);
        const label = resolveItemLabel(itemMap.get(id), id);
        if (over) {
          const colLabel = columnLabelMap.get(String(over.id) as TColumn) ?? String(over.id);
          return `Moved "${label}" over ${colLabel}.`;
        }
        return `"${label}" is no longer over a ${containerNoun}.`;
      },
      onDragEnd({ active, over }) {
        const id = String(active.id);
        const label = resolveItemLabel(itemMap.get(id), id);
        if (over) {
          const colLabel = columnLabelMap.get(String(over.id) as TColumn) ?? String(over.id);
          return `Dropped "${label}" into ${colLabel}.`;
        }
        return `"${label}" was dropped.`;
      },
      onDragCancel({ active }) {
        const id = String(active.id);
        const label = resolveItemLabel(itemMap.get(id), id);
        return `Dragging cancelled. "${label}" returned to its original ${containerNoun}.`;
      },
    };
  }, [itemMap, columnLabelMap, resolveItemLabel, layout]);

  const handleDragStart = (event: DragStartEvent) => {
    const item = itemMap.get(String(event.active.id));
    if (item) setActiveItem(item);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveItem(null);
    const { active, over } = event;
    if (!over || !onItemMoved) return;

    const id = String(active.id);
    const item = itemMap.get(id);
    if (!item) return;

    const fromColumn = active.data.current?.columnKey as TColumn | undefined;
    const toColumn = String(over.id) as TColumn;

    if (!fromColumn || !columnKeySet.has(toColumn) || fromColumn === toColumn) return;
    suppressNextPoliteAnnouncementIdRef.current = id;
    schedulePendingFocusRestore({ id, prefer: "handle" });
    onItemMoved(item, fromColumn, toColumn);
  };

  const handleBoardChangeCapture = useCallback(
    (e: React.FormEvent<HTMLDivElement>) => {
      const target = e.target;
      if (!(target instanceof HTMLSelectElement)) return;
      const entityId = target.closest<HTMLElement>("[data-entity-id]")?.dataset.entityId;
      if (entityId) {
        schedulePendingFocusRestore({ id: entityId, prefer: "select" });
      }
    },
    [schedulePendingFocusRestore],
  );

  const handleBoardClickCapture = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      const trigger = target.closest<HTMLElement>("[data-kanban-column-trigger]");
      if (!trigger) return;
      const entityId = trigger.closest<HTMLElement>("[data-entity-id]")?.dataset.entityId;
      if (entityId) {
        const triggerKey = trigger.getAttribute("data-kanban-column-trigger") || undefined;
        schedulePendingFocusRestore({ id: entityId, prefer: "trigger", triggerKey });
      }
    },
    [schedulePendingFocusRestore],
  );

  const board = (
    <div
      ref={boardRef}
      className="kanban-container"
      onChangeCapture={handleBoardChangeCapture}
      onClickCapture={handleBoardClickCapture}
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {layout === "rows" ? (
        <div className={cn("flex flex-col", compact ? "gap-4" : "gap-5")}>
          {columns.map((col) => {
            const columnItems = itemsByColumn.get(col.key) ?? [];

            if (columnItems.length === 0) {
              return (
                <DroppableColumn
                  key={col.key}
                  id={col.key}
                  className={cn(
                    "rounded-2xl border border-dashed border-gray-200 px-4 py-3 transition-[background-color,border-color,padding]",
                    activeItem ? "border-purple-300 bg-purple-50/20 py-4" : col.color,
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-gray-600">{col.label}</h2>
                      <span className="text-xs text-ink-faded tabular-nums bg-white/80 rounded-full px-2 py-0.5">
                        0
                      </span>
                    </div>
                    <span className="text-xs text-ink-faded">
                      {activeItem ? `Drop here to move to ${col.label}` : col.emptyText}
                    </span>
                  </div>
                </DroppableColumn>
              );
            }

            return (
              <div key={col.key}>
                <div className="flex items-center gap-2 mb-3 px-1">
                  <h2 className="text-sm font-semibold text-gray-700">{col.label}</h2>
                  <span className="text-xs text-ink-faded tabular-nums bg-gray-100 rounded-full px-2 py-0.5">
                    {columnItems.length}
                  </span>
                </div>
                <DroppableColumn
                  id={col.key}
                  className={cn("rounded-2xl", compact ? "p-3" : "p-3.5", col.color)}
                >
                  <div className="kanban-row-grid">
                    {columnItems.map((item, i) => (
                      <DraggableItem
                        key={getItemKey(item)}
                        id={getItemKey(item)}
                        columnKey={col.key}
                        disabled={!isDraggable}
                        index={i}
                      >
                        {renderItem(item)}
                      </DraggableItem>
                    ))}
                  </div>
                </DroppableColumn>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          className={cn(
            "min-h-0",
            compact ? "gap-3" : "gap-3 lg:gap-5",
            columns.length === 3 ? "kanban-cols-3" : "grid grid-cols-1",
          )}
        >
          {columns.map((col) => {
            const columnItems = itemsByColumn.get(col.key) ?? [];
            return (
              <div key={col.key} className="flex flex-col min-h-0 min-w-0">
                <div className="flex items-center gap-2 mb-2.5 px-1">
                  <h2 className="text-sm font-semibold text-gray-700">{col.label}</h2>
                  <span className="text-xs text-ink-faded tabular-nums bg-gray-100 rounded-full px-2 py-0.5">
                    {columnItems.length}
                  </span>
                </div>
                <DroppableColumn
                  id={col.key}
                  className={cn(
                    "flex-1 rounded-2xl min-h-[120px]",
                    compact ? "p-3 space-y-3.5" : "p-3.5 space-y-3.5",
                    col.color,
                  )}
                >
                  {columnItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center pt-8 pb-4">
                      <Inbox className="h-8 w-8 text-gray-300 mb-2" aria-hidden="true" />
                      <p className="text-xs text-ink-faded text-center">{col.emptyText}</p>
                    </div>
                  ) : (
                    columnItems.map((item, i) => (
                      <DraggableItem
                        key={getItemKey(item)}
                        id={getItemKey(item)}
                        columnKey={col.key}
                        disabled={!isDraggable}
                        index={i}
                      >
                        {renderItem(item)}
                      </DraggableItem>
                    ))
                  )}
                </DroppableColumn>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (!isDraggable) return board;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={kanbanCollisionDetection}
      accessibility={{ announcements }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveItem(null);
        clearPendingFocusRestore();
      }}
    >
      {board}
      <DragOverlay dropAnimation={null}>
        {activeItem ? (
          <div
            aria-hidden="true"
            inert
            className="opacity-95 motion-safe:rotate-1 motion-safe:scale-[1.02] pointer-events-none shadow-xl rounded-2xl"
          >
            {renderItem(activeItem)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
