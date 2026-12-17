import { useLayoutEffect, useRef } from "react";

const OVER = ".scrim, .menu, .menubar, .combo-pop";
const REACH = "a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary, [tabindex]";

let home: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const el = e.target as HTMLElement;
    if (!el.closest(OVER)) home = el;
  });
}

// back to wherever the keyboard was before a menu or window opened on top
export function goHome() {
  const find = (css: string) => document.querySelector<HTMLElement>(css);
  const to = home?.isConnected && !(home as HTMLButtonElement).disabled ? home : find(".wall [tabindex='0']") ?? find(".menubar button");
  to?.focus({ preventScroll: true });
}

// f6 goes around the big parts of the window, like it does in most desktop apps
const PANES = ".tabs [tabindex='0'], .empty-ed button, .toolbar .seg button.on, .wall [tabindex='0']";
export function nextPane(dir: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLElement>(PANES)].filter((x) => x.getClientRects().length);
  const now = document.activeElement;
  const block = (x: Element | null) => x?.closest(".wall, .storage, .toolbar, section.card");
  const at = all.findIndex((x) => block(x) === block(now) || (x.closest(".wall") && now?.closest(".storage")));
  all[at < 0 ? (dir > 0 ? 0 : all.length - 1) : (at + dir + all.length) % all.length]?.focus();
}

const topmost = () => [...document.querySelectorAll<HTMLElement>(".scrim > *")].at(-1);

// the box or party slot that's picked, once it's on screen
export const focusPicked = () => void setTimeout(() => (document.querySelector<HTMLElement>(".slot.sel, .member.sel") ?? document.querySelector<HTMLElement>(".wall [tabindex='0']"))?.focus());

// a window on top keeps tab to itself while it's open
export function useModal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.contains(document.activeElement)) el.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || topmost() !== el) return;
      const all = [...el.querySelectorAll<HTMLElement>(REACH)].filter((x) => x.tabIndex >= 0 && x.getClientRects().length);
      const now = document.activeElement as HTMLElement;
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (el.contains(now) && now !== edge && !(e.shiftKey && now === el)) return;
      e.preventDefault();
      (e.shiftKey ? all.at(-1) : all[0])?.focus();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const under = topmost();
        if (under) under.focus();
        else goHome();
      });
    };
  }, []);
  return ref;
}
