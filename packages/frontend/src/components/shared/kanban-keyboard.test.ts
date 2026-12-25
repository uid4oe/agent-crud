import type { Active, ClientRect, DroppableContainer } from "@dnd-kit/core";
import { describe, expect, it, vi } from "vitest";
import { createKanbanCoordinateGetter, kanbanCollisionDetection } from "./kanban-keyboard";

function makeDroppable(id: string): DroppableContainer {
  return {
    id,
    key: id,
    disabled: false,
    node: { current: null },
    rect: { current: null },
    data: { current: {} },
  };
}

describe("kanban keyboard coordinates and collision detection", () => {
  it("prefers a compact 48px empty NoteKanban row over a taller populated neighbor row below", () => {
    const droppableRects = new Map<string, ClientRect>([
      ["general", { left: 0, top: 0, right: 600, bottom: 200, width: 600, height: 200 }],
      ["idea", { left: 0, top: 220, right: 600, bottom: 268, width: 600, height: 48 }],
      ["reference", { left: 0, top: 288, right: 600, bottom: 588, width: 600, height: 300 }],
    ]);

    const rowGetter = createKanbanCoordinateGetter(["general", "idea", "reference"], "rows");
    const preventDefault = vi.fn();

    // Tall 150px card jumping from populated `general` onto compact 48px empty `idea` row
    const coords = rowGetter(
      { code: "ArrowDown", key: "ArrowDown", preventDefault } as unknown as KeyboardEvent,
      {
        active: "note-201",
        currentCoordinates: { x: 12, y: 20 },
        context: {
          droppableRects,
          collisionRect: { left: 12, top: 20, right: 312, bottom: 170, width: 300, height: 150 },
        } as unknown as Parameters<typeof rowGetter>[1]["context"],
      },
    );

    expect(coords).toEqual({ x: 150, y: 220 });

    // Card rect at (150, 220) with height 150 overlaps `idea` by 48px and `reference` by 82px!
    const movedCollisionRect: ClientRect = {
      left: coords!.x,
      top: coords!.y,
      right: coords!.x + 300,
      bottom: coords!.y + 150,
      width: 300,
      height: 150,
    };

    const collisions = kanbanCollisionDetection({
      active: { id: "note-201" } as Active,
      collisionRect: movedCollisionRect,
      droppableRects,
      droppableContainers: [
        makeDroppable("general"),
        makeDroppable("idea"),
        makeDroppable("reference"),
      ],
      pointerCoordinates: null,
    });

    expect(collisions.length).toBeGreaterThan(0);
    expect(collisions[0]?.id).toBe("idea");

    // Pointer directly inside the compact empty row also prefers `idea`
    const pointerCollisions = kanbanCollisionDetection({
      active: { id: "note-201" } as Active,
      collisionRect: movedCollisionRect,
      droppableRects,
      droppableContainers: [
        makeDroppable("general"),
        makeDroppable("idea"),
        makeDroppable("reference"),
      ],
      pointerCoordinates: { x: 250, y: 244 },
    });

    expect(pointerCollisions[0]?.id).toBe("idea");
  });

  it("keeps ArrowDown and ArrowUp anchored inside 3-column bounds without vertical drift", () => {
    const getter = createKanbanCoordinateGetter(["pending", "in_progress", "completed"], "columns");
    const droppableRects = new Map<string, ClientRect>([
      ["pending", { left: 0, top: 0, right: 300, bottom: 160, width: 300, height: 160 }],
      ["in_progress", { left: 320, top: 0, right: 620, bottom: 160, width: 300, height: 160 }],
      ["completed", { left: 640, top: 0, right: 940, bottom: 160, width: 300, height: 160 }],
    ]);

    const preventDefault = vi.fn();
    let coords = { x: 12, y: 24 };

    for (let i = 0; i < 10; i++) {
      const next = getter(
        { code: "ArrowDown", key: "ArrowDown", preventDefault } as unknown as KeyboardEvent,
        {
          active: "task-101",
          currentCoordinates: coords,
          context: {
            droppableRects,
            collisionRect: {
              left: coords.x,
              top: coords.y,
              right: coords.x + 276,
              bottom: coords.y + 120,
              width: 276,
              height: 120,
            },
          } as unknown as Parameters<typeof getter>[1]["context"],
        },
      );
      expect(next).toBeDefined();
      coords = next!;
    }

    expect(coords.x).toBe(12);
    expect(coords.y).toBeGreaterThanOrEqual(0);
    expect(coords.y + 120).toBeLessThanOrEqual(160);

    // ArrowUp also stays clamped inside the column top bound
    const afterUp = getter(
      { code: "ArrowUp", key: "ArrowUp", preventDefault } as unknown as KeyboardEvent,
      {
        active: "task-101",
        currentCoordinates: { x: 12, y: -40 },
        context: {
          droppableRects,
          collisionRect: { left: 12, top: -40, right: 288, bottom: 80, width: 276, height: 120 },
        } as unknown as Parameters<typeof getter>[1]["context"],
      },
    );
    expect(afterUp).toEqual({ x: 12, y: 0 });
  });
});
