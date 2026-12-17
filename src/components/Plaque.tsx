import { useEffect, useRef, type CSSProperties } from "react";
import { useStill } from "../access";

const DEPTH = 14;
const REST = [-10, 18];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function Plaque({ word }: { word: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const still = useStill();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (x: number, y: number) => {
      el.style.setProperty("--rx", `${x.toFixed(2)}deg`);
      el.style.setProperty("--ry", `${y.toFixed(2)}deg`);
      el.style.setProperty("--lit", (1.05 - Math.abs(y) / 120 - x / 200).toFixed(3));
    };
    set(REST[0], REST[1]);
    if (still) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / innerWidth;
      const y = (e.clientY - (r.top + r.height / 2)) / innerHeight;
      set(clamp(-y * 55, -28, 28), clamp(x * 75, -38, 38));
    };
    const rest = () => set(REST[0], REST[1]);
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", rest);
    window.addEventListener("blur", rest);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", rest);
      window.removeEventListener("blur", rest);
    };
  }, [still]);

  return (
    <h1 ref={ref} className="plaque" aria-label={word}>
      {[...word].map((c, i) => {
        const gold = c === "1";
        return (
          <span key={i} className={gold ? "ch one" : "ch"} aria-hidden>
            {Array.from({ length: DEPTH }, (_, n) => {
              const k = DEPTH - n;
              const color = gold
                ? `color-mix(in srgb, var(--accent) ${Math.round(62 - k * 2.4)}%, black)`
                : `color-mix(in srgb, var(--text) ${Math.round(46 - k * 1.9)}%, var(--canvas))`;
              return <i key={k} style={{ transform: `translateZ(${-k}px)`, color } as CSSProperties}>{c}</i>;
            })}
            <b>{c}</b>
          </span>
        );
      })}
    </h1>
  );
}
