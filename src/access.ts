import { useEffect, useSyncExternalStore } from "react";
import { desktop } from "./desktop";
import { getSettings, setSettings, useSettings } from "./settings";

export const ZOOMS = [100, 125, 150, 200];

const calm = typeof matchMedia === "undefined" ? null : matchMedia("(prefers-reduced-motion: reduce)");
const sharp = typeof matchMedia === "undefined" ? null : matchMedia("(prefers-contrast: more)");

const useMedia = (q: MediaQueryList | null) =>
  useSyncExternalStore((fn) => {
    q?.addEventListener("change", fn);
    return () => q?.removeEventListener("change", fn);
  }, () => !!q?.matches);

export const isStill = () => getSettings().still || !!calm?.matches;

export function useStill() {
  return useMedia(calm) || useSettings().still;
}

export function zoomBy(step: -1 | 0 | 1) {
  const at = ZOOMS.indexOf(getSettings().zoom);
  setSettings({ zoom: step ? ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (at < 0 ? 0 : at) + step))] : 100 });
}

// the same for every app here, they all share the stylesheet
export function useAccess() {
  const s = useSettings();
  const still = useStill();
  const more = useMedia(sharp);
  useEffect(() => {
    const d = document.documentElement.dataset;
    d.contrast = s.contrast || more ? "high" : "normal";
    d.font = s.font;
    d.still = still ? "on" : "off";
  }, [s.contrast, s.font, more, still]);
  useEffect(() => {
    document.documentElement.style.setProperty("--zoom", desktop?.setZoom ? String(s.zoom / 100) : "1");
    desktop?.setZoom?.(s.zoom / 100);
  }, [s.zoom]);
}

// for the apps without a menu to put these in
export function useZoomKeys() {
  useEffect(() => {
    if (!desktop?.setZoom) return;
    const key = (e: KeyboardEvent) => {
      const step = { "+": 1, "=": 1, "-": -1, "0": 0 }[e.key] as -1 | 0 | 1 | undefined;
      if (step === undefined || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      e.preventDefault();
      zoomBy(step);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
}

// long messages stay up longer, and with the setting on they wait for the x
export const readingTime = (text: string, least: number) => (getSettings().stay ? Infinity : Math.max(least, 1200 + text.length * 70));
