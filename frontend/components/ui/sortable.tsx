"use client";
import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useId, type CSSProperties, type ReactNode } from "react";

type Props = { ids: (string | number)[]; layout: "list" | "grid"; onMove: (from: number, to: number) => void; children: ReactNode };

/** Drag to reorder with a mouse, or by holding a finger down. Always offer buttons too, for keyboards. */
export function SortableArea({ ids, layout, onMove, children }: Props) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
  return (
    <DndContext
      id={useId()}
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: "Drag to reorder" },
        announcements: { onDragStart: () => undefined, onDragOver: ({ over }) => (over ? `Place ${ids.indexOf(over.id) + 1} of ${ids.length}` : undefined), onDragEnd: () => undefined, onDragCancel: () => undefined },
      }}
      onDragEnd={({ active, over }) => over && active.id !== over.id && onMove(ids.indexOf(active.id), ids.indexOf(over.id))}
    >
      <SortableContext items={ids} strategy={layout === "grid" ? rectSortingStrategy : verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** Put `ref` and `style` on the moving element and `handle` on the part that starts the drag. */
export function useSortableItem(id: string | number, disabled = false) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const style: CSSProperties = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    transition,
    ...(isDragging && { zIndex: 10, position: "relative", opacity: 0.85 }),
  };
  return { ref: setNodeRef, style, handle: listeners };
}

export function moveItem<T>(items: T[], from: number, to: number) {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
