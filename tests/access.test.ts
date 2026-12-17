import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ink } from "../src/components/Editor";
import { slotName } from "../src/components/Storage";
import { openSave } from "../src/lib";
import { TYPE_COLORS } from "../src/lib/data";
import { BUILDERS } from "./all-fixtures";

const css = readFileSync("src/styles.css", "utf8");
const vars = (head: string) => {
  const from = css.indexOf(`\n${head} {\n`) < 0 && css.startsWith(`${head} {\n`) ? 0 : css.indexOf(`\n${head} {\n`);
  return Object.fromEntries([...css.slice(from, css.indexOf("\n}", from)).matchAll(/--([\w-]+): (#[0-9a-f]{3,6});/g)].map((m) => [m[1], m[2]]));
};
const light = (hex: string) => {
  const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const TEXT = ["text", "text-2", "text-3", "accent-text", "good", "bad", "male", "female", "up", "down"];
const ON = ["canvas", "surface", "surface-2", "surface-3", "well"];
const dark = vars(":root");
const day = { ...dark, ...vars(':root[data-theme="light"]') };
const THEMES: [string, Record<string, string>, number][] = [
  ["dark", dark, 4.5],
  ["light", day, 4.5],
  ["dark high contrast", { ...dark, ...vars(':root[data-contrast="high"]') }, 7],
  ["light high contrast", { ...day, ...vars(':root[data-contrast="high"][data-theme="light"]') }, 7],
];

describe("text you can read", () => {
  for (const [name, v, least] of THEMES) {
    it(name, () => {
      expect(TEXT.flatMap((a) => ON.filter((b) => contrast(v[a], v[b]) < least).map((b) => `${a} on ${b}: ${contrast(v[a], v[b]).toFixed(2)}`))).toEqual([]);
      expect(ON.filter((b) => contrast(v.focus, v[b]) < 3)).toEqual([]);
    });
  }

  it("type badges", () => {
    expect(Object.entries(TYPE_COLORS).filter(([, c]) => contrast(c, ink(c)) < 4.5).map(([n]) => n)).toEqual([]);
  });
});

describe("what a screen reader says for a slot", () => {
  it("names the Pokémon and everything the picture shows", async () => {
    const s = await openSave(BUILDERS.sv(), "main");
    const m = s.blank();
    s.setSpecies(m, 25);
    s.setLevel(m, 12);
    s.setShiny(m, true);
    s.setGender(m, "F");
    m.item = [...s.data.items].find(([, n]) => n === "Light Ball")![0];
    expect(slotName(s, m, true)).toBe("Pikachu, Lv. 12, Female, Shiny, Light Ball, ILLEGAL");
    m.nickname = "Sparky";
    expect(slotName(s, m)).toBe("Sparky, Lv. 12, Pikachu, Female, Shiny, Light Ball");
    m.isEgg = true;
    expect(slotName(s, m)).toMatch(/^Egg, Lv\. 12, Pikachu/);
    expect(slotName(s, null)).toBe("Empty");
  });
});
