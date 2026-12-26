import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FALLBACK, accentFor, contrast } from "../src/accent";

const DARK_ON = ["#121215", "#1a1a1f", "#222228", "#2b2b33", "#151519"];
const LIGHT_ON = ["#ececf1", "#ffffff", "#f3f3f7", "#e6e6ed", "#f6f6f9"];
const css = readFileSync("src/styles.css", "utf8");

const hues = () => {
  const out: string[] = ["#000000", "#ffffff", "#808080", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff", "#0078d7", "#e81123", "#ffb900", "#744da9", "#10893e", "#2d7d9a", "#68768a"];
  for (let i = 0; i < 360; i += 7)
    for (const [s, l] of [[1, 0.5], [0.6, 0.3], [0.8, 0.8], [0.3, 0.5]]) {
      const k = (n: number) => (n + i / 30) % 12, a = s * Math.min(l, 1 - l);
      const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
      out.push("#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join(""));
    }
  return out;
};

describe("windows accent", () => {
  it("stays readable for any color someone picks", () => {
    const bad: string[] = [];
    for (const c of hues())
      for (const [dark, on] of [[true, DARK_ON], [false, LIGHT_ON]] as const) {
        const { fill, ink } = accentFor(c, dark);
        for (const b of on) if (contrast(fill, b) < 4.5) bad.push(`${c} ${dark ? "dark" : "light"} ${fill} on ${b}`);
        if (contrast(fill, ink) < 4.5) bad.push(`${c} ink ${ink} on ${fill}`);
      }
    expect(bad).toEqual([]);
  });

  it("the built in colors are the fallback blue", () => {
    const d = accentFor(FALLBACK, true), l = accentFor(FALLBACK, false);
    console.log(d, l);
    expect(css).toContain(`  --accent: ${d.fill};\n  --accent-text: ${d.fill};\n  --focus: ${d.fill};\n  --accent-ink: ${d.ink};`);
    expect(css).toContain(`  --accent: ${l.fill};\n  --accent-text: ${l.fill};\n  --focus: ${l.fill};\n  --accent-ink: ${l.ink};`);
  });
});
