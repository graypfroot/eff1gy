import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { desktop } from "../desktop";
import { Icon } from "./Icon";

export interface MenuItem {
  label: string;
  checked?: boolean;
  shortcut?: string;
  disabled?: boolean;
  run?: () => void;
}

export type MenuEntry = MenuItem | null;

const MAC_KEYS: Record<string, string> = { Ctrl: "⌘", Shift: "⇧", Alt: "⌥", ArrowLeft: "←", ArrowRight: "→", Delete: "⌫" };

function keys(shortcut: string) {
  if (desktop?.platform !== "darwin") return shortcut;
  return shortcut.split("+").map((k) => MAC_KEYS[k] ?? k).join("");
}

export interface MenuDef {
  label: string;
  items: MenuEntry[];
}

interface PanelProps {
  items: MenuEntry[];
  x: number;
  y: number;
  onClose: () => void;
  onSide?: (dir: 1 | -1) => void;
}

export function MenuPanel({ items, x, y, onClose, onSide }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [hi, setHi] = useState(-1);
  const [pos, setPos] = useState({ x, y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)), y: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) });
  }, [x, y, items]);

  useEffect(() => {
    const step = (from: number, dir: number) => {
      for (let n = 1; n <= items.length; n++) {
        const i = (from + dir * n + items.length * 2) % items.length;
        if (items[i] && !items[i]!.disabled) return i;
      }
      return -1;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowDown") setHi((h) => step(h, 1));
      else if (e.key === "ArrowUp") setHi((h) => step(h < 0 ? 0 : h, -1));
      else if (e.key === "ArrowRight") onSide?.(1);
      else if (e.key === "ArrowLeft") onSide?.(-1);
      else if (e.key === "Enter") {
        const item = items[hi];
        if (item && !item.disabled) {
          onClose();
          item.run?.();
        }
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest?.(".menu-btn")) onClose();
    };
    window.addEventListener("keydown", key, true);
    document.addEventListener("mousedown", away, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("blur", onClose);
    };
  }, [items, hi, onClose, onSide]);

  return createPortal(
    <div ref={ref} className="menu" style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {items.map((item, i) =>
        item ? (
          <button key={i} role="menuitem" className={"menu-item" + (i === hi ? " hi" : "")} disabled={item.disabled}
            onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(-1)}
            onClick={() => { onClose(); item.run?.(); }}>
            <span className="grow">{item.label}</span>
            {item.checked && <Icon name="check" size={14} />}
            {item.shortcut && <kbd>{keys(item.shortcut)}</kbd>}
          </button>
        ) : (
          <div key={i} className="menu-sep" />
        ),
      )}
    </div>,
    document.body,
  );
}

interface BarProps {
  menus: MenuDef[];
  title?: string;
  subtitle?: string;
  unsaved?: boolean;
  onSettings?: () => void;
}

export function TitleBar({ menus, title, subtitle, unsaved, onSettings }: BarProps) {
  const [open, setOpen] = useState(-1);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const show = (i: number) => {
    const r = buttons.current[i]?.getBoundingClientRect();
    if (!r) return;
    setAt({ x: r.left, y: r.bottom + 4 });
    setOpen(i);
  };

  const platform = desktop?.platform;
  return (
    <header className={"titlebar" + (platform === "darwin" ? " mac" : platform ? " win" : "")}>
      <span className="brand"><img src="./icon.png" alt="" /></span>
      {menus.map((m, i) => (
        <button key={m.label} ref={(el) => { buttons.current[i] = el; }} className={"menu-btn" + (open === i ? " open" : "")}
          onMouseDown={(e) => { e.preventDefault(); if (open === i) setOpen(-1); else show(i); }}
          onMouseEnter={() => open >= 0 && open !== i && show(i)}>
          {m.label}
        </button>
      ))}
      {onSettings && (
        <button className="menu-btn gear" title="Settings" aria-label="Settings" onClick={onSettings}><Icon name="sliders" size={15} /></button>
      )}
      {title && (
        <div className="doc-title">
          {unsaved && <span className="dot" />}
          <b>{title}</b>
          {subtitle && <span>{subtitle}</span>}
        </div>
      )}
      {open >= 0 && (
        <MenuPanel items={menus[open].items} x={at.x} y={at.y} onClose={() => setOpen(-1)}
          onSide={(d) => show((open + d + menus.length) % menus.length)} />
      )}
    </header>
  );
}

export function useShortcuts(menus: MenuDef[]) {
  const ref = useRef(menus);
  ref.current = menus;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
      let key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (key === "Backspace" && desktop?.platform === "darwin") key = "Delete";
      const combo = [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.shiftKey ? "Shift" : "", e.altKey ? "Alt" : "", key].filter(Boolean).join("+");
      for (const menu of ref.current) {
        for (const item of menu.items) {
          if (!item?.shortcut || item.shortcut !== combo) continue;
          const plain = !e.ctrlKey && !e.metaKey;
          const clipboard = combo === "Ctrl+C" || combo === "Ctrl+V" || combo === "Ctrl+X";
          if (typing && (plain || clipboard)) return;
          if (document.querySelector(".combo-pop, .scrim")) return;
          e.preventDefault();
          if (!item.disabled) item.run?.();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
