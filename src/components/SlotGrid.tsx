import { useRef, useState, type ReactNode } from "react";

// where an arrow key goes from the slot it was pressed on. null when it isn't one, or there's nowhere to go
export function walk(e: React.KeyboardEvent, cols: number, size: number): number | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const at = Number((e.target as HTMLElement).dataset.i ?? 0);
  const next = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - cols, ArrowDown: at + cols, Home: 0, End: size - 1 }[e.key];
  if (next === undefined) return null;
  e.preventDefault();
  return next >= 0 && next < size ? next : null;
}

export const focusSlot = (host: Element | null, i: number) => host?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus();

interface Props {
  label: string;
  cols: number;
  size: number;
  onTurn?: (dir: 1 | -1) => void;
  slot: (i: number, props: object) => ReactNode;
}

// a box where tab stops once and the arrow keys walk around
export function SlotGrid({ label, cols, size, onTurn, slot }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const stop = Math.min(at, size - 1);
  const keys = (e: React.KeyboardEvent) => {
    if (onTurn && (e.key === "PageDown" || e.key === "PageUp")) {
      e.preventDefault();
      return onTurn(e.key === "PageDown" ? 1 : -1);
    }
    const next = walk(e, cols, size);
    if (next !== null) focusSlot(ref.current, next);
  };
  return (
    <div className="grid" role="grid" aria-label={label} ref={ref} onKeyDown={keys} style={{ "--cols": cols } as React.CSSProperties}>
      {Array.from({ length: Math.ceil(size / cols) }, (_, r) => (
        <div key={r} role="row" className="grid-row">
          {Array.from({ length: Math.min(cols, size - r * cols) }, (_, c) => {
            const i = r * cols + c;
            return slot(i, { role: "gridcell", "data-i": i, tabIndex: i === stop ? 0 : -1, onFocus: () => setAt(i) });
          })}
        </div>
      ))}
    </div>
  );
}
