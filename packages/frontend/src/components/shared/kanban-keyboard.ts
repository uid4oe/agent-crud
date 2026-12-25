import {
  type ClientRect,
  type CollisionDetection,
  closestCenter,
  type KeyboardCoordinateGetter,
  pointerWithin,
  rectIntersection,
} from "@dnd-kit/core";

function findCurrentRectIndex<TColumn extends string>(
  rects: Array<{ idx: number; key: TColumn; rect: ClientRect }>,
  currentCoordinates: { x: number; y: number },
): number {
  let currentPos = rects.findIndex(
    ({ rect }) =>
      currentCoordinates.x >= rect.left &&
      currentCoordinates.x <= rect.right &&
      currentCoordinates.y >= rect.top &&
      currentCoordinates.y <= rect.bottom,
  );

  if (currentPos === -1) {
    let bestDist = Number.POSITIVE_INFINITY;
    rects.forEach(({ rect }, i) => {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = Math.hypot(currentCoordinates.x - cx, currentCoordinates.y - cy);
      if (dist < bestDist) {
        bestDist = dist;
        currentPos = i;
      }
    });
  }

  return Math.max(0, currentPos);
}

/**
 * Prefer a droppable container directly under the pointer or containing the dragged card's
 * top-center reference point before falling back to intersection area. This ensures tall cards
 * drop cleanly onto compact empty rows even when their lower edge overlaps a populated row below.
 */
export const kanbanCollisionDetection: CollisionDetection = (args) => {
  if (args.pointerCoordinates) {
    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) {
      return pointerHits;
    }
  }

  const { collisionRect, droppableContainers, droppableRects } = args;
  const refX = collisionRect.left + collisionRect.width / 2;
  const refY = collisionRect.top + Math.min(12, collisionRect.height / 2);

  const directHits: Array<{
    id: (typeof droppableContainers)[number]["id"];
    container: (typeof droppableContainers)[number];
    height: number;
    dist: number;
  }> = [];

  for (const container of droppableContainers) {
    const rect = droppableRects.get(container.id);
    if (!rect) continue;

    const horizontallyInside = refX >= rect.left && refX <= rect.right;
    const verticallyInside =
      (refY >= rect.top && refY <= rect.bottom) ||
      (collisionRect.top >= rect.top && collisionRect.top < rect.bottom);

    if (horizontallyInside && verticallyInside) {
      const cy = rect.top + rect.height / 2;
      directHits.push({
        id: container.id,
        container,
        height: rect.height,
        dist: Math.abs(refY - cy),
      });
    }
  }

  if (directHits.length > 0) {
    directHits.sort((a, b) => a.height - b.height || a.dist - b.dist);
    return directHits.map((hit) => ({
      id: hit.id,
      data: { droppableContainer: hit.container, value: hit.dist },
    }));
  }

  const intersections = rectIntersection(args);
  if (intersections.length > 0) {
    return intersections;
  }

  return closestCenter(args);
};

/**
 * Custom keyboard coordinate getter that jumps directly between Kanban column/row
 * droppable rects so keyboard drag-and-drop works reliably across wide layouts.
 */
export function createKanbanCoordinateGetter<TColumn extends string>(
  columnKeys: readonly TColumn[],
  effectiveLayout: "columns" | "rows",
): KeyboardCoordinateGetter {
  return (event, { currentCoordinates, context }) => {
    const key = event.code || event.key;

    if (key !== "ArrowRight" && key !== "ArrowLeft" && key !== "ArrowDown" && key !== "ArrowUp") {
      return undefined;
    }

    event.preventDefault();

    const rects = columnKeys
      .map((colKey, idx) => ({
        idx,
        key: colKey,
        rect: context.droppableRects.get(colKey) ?? null,
      }))
      .filter(
        (entry): entry is { idx: number; key: TColumn; rect: NonNullable<typeof entry.rect> } =>
          Boolean(entry.rect),
      );

    // Detect stacked geometry when narrow containers collapse columns into a vertical stack
    const isVerticallyStacked =
      effectiveLayout === "rows" ||
      (rects.length >= 2 &&
        Math.abs(rects[1].rect.top - rects[0].rect.top) >
          Math.abs(rects[1].rect.left - rects[0].rect.left));

    const isColumnJump =
      key === "ArrowRight" ||
      key === "ArrowLeft" ||
      (isVerticallyStacked && (key === "ArrowDown" || key === "ArrowUp"));

    if (!isColumnJump) {
      if (rects.length === 0) {
        return { x: currentCoordinates.x, y: currentCoordinates.y };
      }
      const activeRect = rects[findCurrentRectIndex(rects, currentCoordinates)].rect;
      const activeHeight = context.collisionRect?.height ?? 0;
      const minY = activeRect.top;
      const maxY = Math.max(activeRect.top, activeRect.bottom - Math.max(activeHeight, 1));
      const clampedY = Math.max(minY, Math.min(maxY, currentCoordinates.y));
      return {
        x: currentCoordinates.x,
        y: clampedY,
      };
    }

    const delta = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;

    if (rects.length === 0) {
      return {
        x: currentCoordinates.x + (key === "ArrowRight" ? 240 : key === "ArrowLeft" ? -240 : 0),
        y: currentCoordinates.y + (key === "ArrowDown" ? 160 : key === "ArrowUp" ? -160 : 0),
      };
    }

    const currentPos = findCurrentRectIndex(rects, currentCoordinates);
    const targetPos = Math.max(0, Math.min(rects.length - 1, currentPos + delta));
    const targetRect = rects[targetPos].rect;
    const activeWidth = context.collisionRect?.width ?? 0;
    const activeHeight = context.collisionRect?.height ?? 0;

    // Position the active item's top-left corner so its collision rect centers cleanly
    // inside the target droppable without bleeding into adjacent columns or tall neighbor rows.
    const x = targetRect.left + Math.max(0, (targetRect.width - activeWidth) / 2);
    const y =
      activeHeight === 0
        ? targetRect.top + Math.min(48, targetRect.height / 2)
        : targetRect.height > activeHeight
          ? targetRect.top + Math.min(48, (targetRect.height - activeHeight) / 2)
          : targetRect.top;

    return { x, y };
  };
}
