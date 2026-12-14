import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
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

export function Combo({ value, options, onChange, disabled, icon }: ComboProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hi, setHi] = useState(0);
  const [box, setBox] = useState({ left: 0, top: 0, width: 0, height: 0, up: false });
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

  const show = (initial = "") => {
    if (disabled || !anchor.current) return;
    const r = anchor.current.getBoundingClientRect();
    const height = Math.min(320, options.length * ROW + 12 + (searchable ? 43 : 0));
    const up = r.bottom + height + 8 > window.innerHeight && r.top > window.innerHeight - r.bottom;
    setBox({ left: Math.min(r.left, window.innerWidth - Math.max(r.width, 210) - 8), top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 210), height, up });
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

  useLayoutEffect(() => {
    if (!open) return;
    const el = list.current?.children[hi] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [open, hi, shown]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !list.current?.parentElement?.contains(t)) close(false);
    };
    const gone = () => close(false);
    document.addEventListener("mousedown", away, true);
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    };
  }, [open]);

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
        <div className="combo-pop" style={{ left: box.left, width: box.width, maxHeight: box.height, ...(box.up ? { bottom: window.innerHeight - box.top } : { top: box.top }) }}>
          {searchable && (
            <div className="combo-search">
              <input className="field" autoFocus value={query} spellCheck={false} placeholder={t("Search")}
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
