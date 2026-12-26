import type { Desktop } from "./desktop";

export const FALLBACK = "#0078d4";
const DARK_ON = ["#121215", "#1a1a1f", "#222228", "#2b2b33", "#151519"];
const LIGHT_ON = ["#ececf1", "#ffffff", "#f3f3f7", "#e6e6ed", "#f6f6f9"];

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const hex = (c: number[]) => "#" + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");

export const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function toLch(h: string) {
  const [r, g, b] = rgb(h).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function fromLch(L: number, c: number, h: number) {
  const A = c * Math.cos(h), B = c * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const out = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707664223 * s,
  ];
  return out.every((v) => v >= -0.0005 && v <= 1.0005) ? out.map(gam) : null;
}

export function accentFor(base: string, dark: boolean) {
  const { c: c0, h } = toLch(base);
  const on = dark ? DARK_ON : LIGHT_ON;
  let L = dark ? 0.78 : 0.5;
  for (;;) {
    let c = Math.min(c0, dark ? 0.13 : 0.15), out = fromLch(L, c, h);
    while (!out && c > 0) out = fromLch(L, (c = Math.max(0, c - 0.005)), h);
    const fill = hex(out ?? [L, L, L]);
    if (on.every((b) => contrast(fill, b) >= 4.6) || L <= 0.05 || L >= 0.98) {
      const ink = contrast(fill, "#ffffff") > contrast(fill, "#0b0c10") ? "#ffffff" : "#0b0c10";
      return { fill, ink };
    }
    L += dark ? 0.01 : -0.01;
  }
}

export function setAccent(color: string | null | undefined) {
  const root = document.documentElement;
  const m = /^#?([0-9a-f]{6})/i.exec(color ?? "");
  if (!m) return root.removeAttribute("data-os-accent");
  for (const [k, dark] of [["d", true], ["l", false]] as const) {
    const { fill, ink } = accentFor(`#${m[1].toLowerCase()}`, dark);
    root.style.setProperty(`--os-${k}`, fill);
    root.style.setProperty(`--os-${k}-ink`, ink);
  }
  root.setAttribute("data-os-accent", "");
}

export function followAccent() {
  const desktop = (window as unknown as { desktop?: Desktop }).desktop;
  if (!desktop?.accent) return;
  desktop.accent().then(setAccent, () => {});
  desktop.onAccent?.(setAccent);
}
