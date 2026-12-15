import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../lib/i18n";
import { createPortal } from "react-dom";
import type { Option } from "../lib";
import { Icon } from "./Icon";

interface NumProps {
  value: number;
  min?: number;
  max: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  hex?: boolean;
  className?: string;
}

export function Num({ value, min = 0, max, onChange, disabled, hex, className = "" }: NumProps) {
  const show = (v: number) => (hex ? v.toString(16).toUpperCase().padStart(8, "0") : String(v));
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(show(value));
  }, [value]);
  const parse = (t: string) => (hex ? parseInt(t, 16) : Number(t));
  return (
    <input
      className={`field num ${className}`}
      inputMode={hex ? "text" : "numeric"}
      value={text}
      disabled={disabled}
      spellCheck={false}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        const v = parse(t);
        if (t.trim() !== "" && Number.isInteger(v) && v >= min && v <= max && v !== value) onChange(v);
      }}
      onFocus={(e) => {
        focused.current = true;
        e.target.select();
      }}
      onBlur={() => {
        focused.current = false;
        const v = parse(text);
        const fixed = Number.isFinite(v) ? Math.min(max, Math.max(min, Math.trunc(v))) : value;
        if (fixed !== value) onChange(fixed);
        setText(show(fixed));
      }}
      onKeyDown={(e) => {
        if (hex || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        const next = Math.min(max, Math.max(min, value + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)));
        if (next !== value) {
          onChange(next);
          setText(show(next));
        }
      }}
    />
  );
}

interface TextProps {
  value: string;
  max: number;
  clean?: (s: string, max: number) => string;
  onChange: (s: string) => void;
  placeholder?: string;
}

export function Text({ value, max, clean, onChange, placeholder }: TextProps) {
  return (
    <input className="field" value={value} maxLength={max} spellCheck={false} placeholder={placeholder}
      onChange={(e) => onChange(clean ? clean(e.target.value, max) : e.target.value)} />
  );
}

export function Check({ value, onChange, children }: { value: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return (
    <button className={"check" + (value ? " on" : "")} role="checkbox" aria-checked={value} onClick={() => onChange(!value)}>
      <span className="box"><Icon name="check" size={12} /></span>
      {children}
    </button>
  );
}

export function Seg<T extends string>({ options, value, onChange }: { options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? "on" : ""} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: T[]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((tab) => (
        <button key={tab} className={"tab" + (tab === value ? " on" : "")} onClick={() => onChange(tab)}>{t(tab)}</button>
      ))}
    </div>
  );
}

interface ComboProps {
  value: number;
  options: Option[];
  onChange: (v: number) => void;
  disabled?: boolean;
  icon?: (value: number) => ReactNode;
}

const ROW = 28;
// on a phone the keyboard would cover the list, so there it only opens when the search box gets tapped
const touch = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

export function Combo({ value, options, onChange, disabled, icon }: ComboProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const [box, setBox] = useState<{ left: number; top?: number; bottom?: number; width: number; height: number }>({ left: 0, top: 0, width: 0, height: 0 });
  const anchor = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o[0] === value);
  const searchable = options.length > 8;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const starts: Option[] = [];
    const rest: Option[] = [];
    for (const o of options) {
      const l = o[1].toLowerCase();
      if (l.startsWith(q)) starts.push(o);
      else if (l.includes(q)) rest.push(o);
    }
    return [...starts, ...rest];
  }, [options, query]);

  // keeps the list inside the part of the screen that's actually visible, which a phone keyboard makes smaller
  const place = useCallback(() => {
    if (!anchor.current) return;
    const r = anchor.current.getBoundingClientRect();
    const vv = window.visualViewport;
    const top = vv?.offsetTop ?? 0;
    const bottom = top + (vv?.height ?? window.innerHeight);
    const want = Math.min(320, options.length * ROW + 12 + (searchable ? 43 : 0));
    const width = Math.max(r.width, 210);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = bottom - r.bottom - 12, above = r.top - top - 12, enough = Math.min(want, 160);
    if (below >= want || below >= above) {
      if (below >= enough) return setBox({ left, top: r.bottom + 4, width, height: Math.min(want, below) });
    } else if (above >= enough) return setBox({ left, bottom: window.innerHeight - r.top + 4, width, height: Math.min(want, above) });
    const height = Math.min(want, bottom - top - 16);
    setBox({ left, top: top + 8, width, height });
  }, [options.length, searchable]);

  const show = (initial = "") => {
    if (disabled || !anchor.current) return;
    place();
    setQuery(initial);
    setHi(initial ? 0 : Math.max(0, options.findIndex((o) => o[0] === value)));
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) anchor.current?.focus();
  };
  const choose = (o: Option | undefined) => {
    if (!o) return;
    close();
    if (o[0] !== value) onChange(o[0]);
  };

  // only when it opens, the highlight moves or the search changes. the options can be a new array on every render, and
  // scrolling for that would pull the list back from under a finger
  useLayoutEffect(() => {
    if (!open) return;
    const l = list.current;
    const el = l?.children[hi] as HTMLElement | undefined;
    if (!l || !el) return;
    if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight;
  }, [open, hi, query]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !list.current?.parentElement?.contains(t)) close(false);
    };
    const gone = () => close(false);
    // a phone's keyboard and address bar change the height, turning it changes the width
    const width = window.innerWidth;
    const resized = () => (window.innerWidth === width ? place() : gone());
    document.addEventListener("mousedown", away, true);
    window.addEventListener("resize", resized);
    window.visualViewport?.addEventListener("resize", place);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("resize", resized);
      window.visualViewport?.removeEventListener("resize", place);
      window.removeEventListener("blur", gone);
    };
  }, [open, place]);

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") setHi((h) => Math.min(shown.length - 1, h + 1));
    else if (e.key === "ArrowUp") setHi((h) => Math.max(0, h - 1));
    else if (e.key === "PageDown") setHi((h) => Math.min(shown.length - 1, h + 8));
    else if (e.key === "PageUp") setHi((h) => Math.max(0, h - 8));
    else if (e.key === "Enter") choose(shown[hi]);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") { close(false); return; }
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <>
      <button ref={anchor} type="button" className={"combo" + (open ? " open" : "")} disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (open) return keys(e);
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); }
          else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") { e.preventDefault(); show(e.key); }
        }}>
        {icon && current && <span className="opt-icon">{icon(value)}</span>}
        <span className={"label" + (current ? "" : " muted")}>{current ? current[1] : `#${value}`}</span>
        <span className="chev"><Icon name="chevronDown" size={14} /></span>
      </button>
      {open && createPortal(
        <div className="combo-pop" style={{ left: box.left, width: box.width, maxHeight: box.height, ...(box.bottom !== undefined ? { bottom: box.bottom } : { top: box.top }) }}>
          {searchable && (
            <div className="combo-search">
              <input className="field" autoFocus={!touch()} value={query} spellCheck={false} placeholder={t("Search")}
                onChange={(e) => { setQuery(e.target.value); setHi(0); }} onKeyDown={keys} />
            </div>
          )}
          <div className="combo-list" ref={list} tabIndex={-1} onKeyDown={keys}>
            {shown.map((o, i) => (
              <button key={o[0]} type="button" className={"combo-opt" + (i === hi ? " hi" : "") + (o[0] === value ? " sel" : "")}
                onMouseMove={() => i !== hi && setHi(i)} onClick={() => choose(o)}>
                {icon && <span className="opt-icon">{icon(o[0])}</span>}
                <span>{o[1]}</span>
              </button>
            ))}
            {!shown.length && <div className="combo-empty">{t("No matches")}</div>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
