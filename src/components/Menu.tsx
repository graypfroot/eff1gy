import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { desktop } from "../desktop";
import { goHome } from "../focus";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

export interface MenuItem {
  label: string;
  checked?: boolean;
  shortcut?: string;
  disabled?: boolean;
  anywhere?: boolean;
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
  label: string;
  onClose: () => void;
  onSide?: (dir: 1 | -1) => void;
  onBack?: () => void;
  byKeys?: boolean;
}

export function MenuPanel({ items, x, y, label, onClose, onSide, onBack = goHome, byKeys }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [hi, setHi] = useState(() => (byKeys ? items.findIndex((i) => i && !i.disabled) : -1));
  const [pos, setPos] = useState({ x, y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)), y: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) });
  }, [x, y, items]);

  // screen readers read whatever has the focus, so it follows the arrow keys
  const keyed = useRef(!!byKeys);
  useLayoutEffect(() => {
    if (keyed.current && hi >= 0) (ref.current?.children[hi] as HTMLElement | undefined)?.focus();
    else if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
  }, [hi]);

  useEffect(() => {
    const to = (i: number) => {
      keyed.current = true;
      if (i >= 0) setHi(i);
    };
    const step = (from: number, dir: number) => {
      for (let n = 1; n <= items.length; n++) {
        const i = (from + dir * n + items.length * 2) % items.length;
        if (items[i] && !items[i]!.disabled) return i;
      }
      return -1;
    };
    const key = (e: KeyboardEvent) => {
      const letter = e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey ? e.key.toLowerCase() : "";
      if (e.key === "Escape" || e.key === "Tab") {
        onClose();
        onBack();
      } else if (e.key === "ArrowDown") to(step(hi, 1));
      else if (e.key === "ArrowUp") to(step(hi < 0 ? 0 : hi, -1));
      else if (e.key === "Home") to(step(-1, 1));
      else if (e.key === "End") to(step(0, -1));
      else if (letter) {
        const n = items.length;
        const order = Array.from({ length: n }, (_, k) => (hi + 1 + k + n) % n);
        to(order.find((i) => items[i] && !items[i]!.disabled && items[i]!.label.toLowerCase().startsWith(letter)) ?? -1);
      }
      else if (e.key === "ArrowRight") onSide?.(1);
      else if (e.key === "ArrowLeft") onSide?.(-1);
      else if (e.key === "Enter" || e.key === " ") {
        const item = items[hi];
        if (item && !item.disabled) {
          onClose();
          goHome();
          item.run?.();
        }
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const away = (e: MouseEvent) => {
      const on = e.target as HTMLElement;
      if (!ref.current?.contains(on) && !on.closest?.(".menu-btn")) onClose();
    };
    window.addEventListener("keydown", key, true);
    document.addEventListener("mousedown", away, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("mousedown", away, true);
      window.removeEventListener("blur", onClose);
    };
  }, [items, hi, onClose, onSide, onBack]);

  return createPortal(
    <div ref={ref} className="menu" style={{ left: pos.x, top: pos.y }} role="menu" aria-label={label} tabIndex={-1} onContextMenu={(e) => e.preventDefault()}>
      {items.map((item, i) =>
        item ? (
          <button key={i} {...(item.checked === undefined ? { role: "menuitem" } : { role: "menuitemcheckbox", "aria-checked": item.checked })} tabIndex={-1}
            aria-keyshortcuts={item.shortcut?.replace("Ctrl", desktop?.platform === "darwin" ? "Meta" : "Control")} className={"menu-item" + (i === hi ? " hi" : "")} disabled={item.disabled}
            onMouseEnter={() => { keyed.current = false; setHi(i); }} onMouseLeave={() => setHi(-1)}
            onClick={() => { onClose(); goHome(); item.run?.(); }}>
            <span className="grow">{item.label}</span>
            {item.checked && <Icon name="check" size={14} />}
            {item.shortcut && <kbd aria-hidden>{keys(item.shortcut)}</kbd>}
          </button>
        ) : (
          <div key={i} className="menu-sep" role="separator" />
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
}

export function TitleBar({ menus, title, subtitle, unsaved }: BarProps) {
  const [open, setOpen] = useState(-1);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [byKeys, setByKeys] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const show = (i: number, keyed = false) => {
    const r = buttons.current[i]?.getBoundingClientRect();
    if (!r) return;
    setAt({ x: r.left, y: r.bottom + 4 });
    setByKeys(keyed);
    setOpen(i);
  };
  const step = (e: React.KeyboardEvent) => {
    if (open >= 0) return;
    const i = buttons.current.indexOf(e.target as HTMLButtonElement);
    const n = menus.length;
    if (e.key === "ArrowRight") buttons.current[(i + 1) % n]?.focus();
    else if (e.key === "ArrowLeft") buttons.current[(i + n - 1) % n]?.focus();
    else if (e.key === "ArrowDown") show(i, true);
    else if (e.key === "Escape") goHome();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "F10" || e.shiftKey || document.querySelector(".scrim, .menu")) return;
      e.preventDefault();
      buttons.current[0]?.focus();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const platform = desktop?.platform;
  return (
    <header className={"titlebar" + (platform === "darwin" ? " mac" : platform ? " win" : "")}>
      <span className="brand"><img src="./icon.png" alt="" /></span>
      <div className="menubar" role="menubar" aria-label={t("Menu")} onKeyDown={step}>
        {menus.map((m, i) => (
          <button key={m.label} ref={(el) => { buttons.current[i] = el; }} className={"menu-btn" + (open === i ? " open" : "")}
            role="menuitem" aria-haspopup="menu" aria-expanded={open === i} tabIndex={i ? -1 : 0}
            onMouseDown={(e) => { e.preventDefault(); if (open === i) setOpen(-1); else show(i); }}
            onClick={(e) => e.detail === 0 && show(i, true)}
            onMouseEnter={() => open >= 0 && open !== i && show(i)}>
            {m.label}
          </button>
        ))}
      </div>
      {title && (
        <div className="doc-title">
          {unsaved && <span className="dot" role="img" aria-label={t("Unsaved changes")} />}
          <h1>{title}</h1>
          {subtitle && <span>{subtitle}</span>}
        </div>
      )}
      {open >= 0 && (
        <MenuPanel key={open} label={menus[open].label} items={menus[open].items} x={at.x} y={at.y} byKeys={byKeys} onClose={() => setOpen(-1)}
          onBack={() => buttons.current[open]?.focus()} onSide={(d) => show((open + d + menus.length) % menus.length, true)} />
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
      const bigger = (e.ctrlKey || e.metaKey) && key === "+";
      if (bigger) key = "=";
      const combo = [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.shiftKey && !bigger ? "Shift" : "", e.altKey ? "Alt" : "", key].filter(Boolean).join("+");
      for (const menu of ref.current) {
        for (const item of menu.items) {
          if (!item?.shortcut || item.shortcut !== combo) continue;
          const plain = !e.ctrlKey && !e.metaKey;
          const editing = /^Ctrl\+(Shift\+)?(C|V|X|A|Z|Y|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|Backspace|Delete)$/.test(combo);
          if (typing && (plain || editing)) return;
          if (!item.anywhere && document.querySelector(".combo-pop, .scrim")) return;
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
