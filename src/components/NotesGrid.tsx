import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";

// Masonry layout: the grid has short fixed rows and each card spans as many as
// its height needs, so a short note fills the gap under a short column instead
// of waiting for the tallest card in the row above it.
export function NotesGrid({
  style,
  children,
}: {
  style?: CSSProperties;
  children: ReactNode;
}) {
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = grid.current!;
    // Every height is read before any span is set: alternating the two makes
    // the browser lay out the whole page again for each card.
    const resize = new ResizeObserver((entries) => {
      const css = getComputedStyle(el);
      const row = parseFloat(css.gridAutoRows) || 1;
      const gap = parseFloat(css.columnGap) || 0;
      const cards = entries.map((entry) => entry.target as HTMLElement);
      const spans = cards.map((card) =>
        Math.ceil((card.offsetHeight + gap) / row),
      );
      cards.forEach((card, i) => {
        card.style.gridRowEnd = `span ${spans[i]}`;
      });
    });
    for (const card of el.children) resize.observe(card);
    const changed = new MutationObserver((records) => {
      for (const { removedNodes, addedNodes } of records) {
        for (const card of removedNodes) resize.unobserve(card as Element);
        for (const card of addedNodes) resize.observe(card as Element);
      }
    });
    changed.observe(el, { childList: true });
    return () => {
      resize.disconnect();
      changed.disconnect();
    };
  }, []);
  return (
    <div ref={grid} className="notes-grid" style={style}>
      {children}
    </div>
  );
}
