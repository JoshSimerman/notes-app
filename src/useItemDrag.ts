import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  dragBlock,
  dropTarget,
  moveItem,
  type Item,
  type ItemRow,
} from "../shared/notes";
import { useLatest } from "./hooks";

// Reorders and nests checklist items by dragging their handles. `active` holds
// the rows that can move, and `body` is the element they scroll in.
export function useItemDrag({
  items,
  active,
  body: bodyRef,
  onMove,
}: {
  items: Item[];
  active: ItemRow[];
  body: RefObject<HTMLDivElement | null>;
  onMove: (items: Item[]) => void;
}) {
  const rows = useRef(new Map<string, HTMLDivElement>());
  // A drag's handlers outlive the render that started it, and a save can land
  // mid-drag; they read this so a drop isn't based on an outdated version.
  const latest = useLatest({ items, onMove });
  // A drag picks up a block of rows (an item, or a parent and its children).
  // `to` and `level` are where it would land, from dropTarget.
  const [drag, setDrag] = useState<{
    id: string;
    from: number;
    size: number;
    to: number;
    level: 0 | 1;
    offset: number;
    shift: number;
  } | null>(null);

  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    const body = bodyRef.current;
    if (event.button !== 0 || !body) return;
    event.preventDefault();
    stopDrag.current?.();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const { from, size } = dragBlock(active, id);
    const startLevel = active[from].level;
    const top = (el: HTMLElement) =>
      el.getBoundingClientRect().top -
      body.getBoundingClientRect().top +
      body.scrollTop;
    // Row positions in scroll-content coordinates, measured once at the start.
    const slots = active.map((r) => {
      const el = rows.current.get(r.item.id)!;
      return { top: top(el), height: el.offsetHeight };
    });
    const gap =
      slots.length > 1 ? slots[1].top - slots[0].top - slots[0].height : 0;
    const last = slots[from + size - 1];
    const blockHeight = last.top + last.height - slots[from].top;
    const shift = blockHeight + gap;
    // Middles of the rows the block can move between.
    const others = [...slots.slice(0, from), ...slots.slice(from + size)].map(
      (slot) => slot.top + slot.height / 2,
    );
    const startY = event.clientY + body.scrollTop;
    const startX = event.clientX;
    let pointerY = event.clientY;
    let pointerX = event.clientX;
    let current = {
      id,
      from,
      size,
      to: from,
      level: startLevel,
      offset: 0,
      shift,
    };
    setDrag(current);
    const update = () => {
      const offset = pointerY + body.scrollTop - startY;
      const center = slots[from].top + blockHeight / 2 + offset;
      // Sideways moves nest the item under the one above, or lift it out.
      const dx = pointerX - startX;
      const wanted: 0 | 1 = dx > 24 ? 1 : dx < -24 ? 0 : startLevel;
      const target = dropTarget(
        latest.current.items,
        id,
        others.filter((middle) => middle < center).length,
        wanted,
      );
      current = { ...current, ...target, offset };
      setDrag(current);
    };
    let frame = 0;
    const autoscroll = () => {
      // The item was removed or checked on another device.
      if (!handle.isConnected) return stop();
      const bounds = body.getBoundingClientRect();
      const edge = 48;
      const speed =
        pointerY < bounds.top + edge
          ? -Math.ceil((bounds.top + edge - pointerY) / 4)
          : pointerY > bounds.bottom - edge
            ? Math.ceil((pointerY - bounds.bottom + edge) / 4)
            : 0;
      if (speed) {
        body.scrollTop += speed;
        update();
      }
      frame = requestAnimationFrame(autoscroll);
    };
    frame = requestAnimationFrame(autoscroll);
    const pointerMove = (e: PointerEvent) => {
      pointerY = e.clientY;
      pointerX = e.clientX;
      update();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", pointerMove);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      stopDrag.current = null;
      setDrag(null);
    };
    stopDrag.current = stop;
    const end = (e: PointerEvent) => {
      stop();
      if (e.type !== "pointerup") return;
      const moved = moveItem(
        latest.current.items,
        id,
        current.to,
        current.level,
      );
      if (moved) latest.current.onMove(moved);
    };
    handle.addEventListener("pointermove", pointerMove);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }
  // While dragging, the block follows the pointer (shifted sideways when it
  // will nest or un-nest) and the rows it passes slide to make room.
  function rowStyle(index: number) {
    if (!drag) return undefined;
    const { from, size, to, offset, shift } = drag;
    if (index >= from && index < from + size) {
      const x = index === from ? (drag.level - active[from].level) * 28 : 0;
      return { transform: `translate(${x}px, ${offset}px)` };
    }
    const other = index < from ? index : index - size;
    const y =
      index < from && other >= to
        ? shift
        : index >= from + size && other < to
          ? -shift
          : 0;
    return { transform: `translateY(${y}px)` };
  }

  return {
    dragging: !!drag,
    startDrag,
    rowStyle,
    isDragged: (index: number) =>
      !!drag && index >= drag.from && index < drag.from + drag.size,
    // Keeps track of a row's element, to measure it and focus its handle.
    rowRef: (id: string) => (el: HTMLDivElement | null) => {
      if (el) rows.current.set(id, el);
      else rows.current.delete(id);
    },
    focusHandle: (id: string) =>
      rows.current
        .get(id)
        ?.querySelector<HTMLButtonElement>(".drag-handle")
        ?.focus(),
  };
}
export type ItemDrag = ReturnType<typeof useItemDrag>;
