import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";
import { livingDex } from "../src/lib/livingdex";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);
const base = { forms: false, shiny: false, missingOnly: true, keepIllegal: false, level: 50 };

describe("living dex", () => {
  it.each(["e", "hgss", "b2w2", "oras", "usum", "lgpe", "swsh", "bdsp", "sv"])("fills %s with legal pokemon only", async (kind) => {
    const s = await open(kind);
    const learn = await loadLearnsets(s);
    const { mons, illegal } = livingDex(s, () => s.blank(), learn, base);
    expect(mons.length).toBeGreaterThan(kind === "lgpe" ? 140 : 150);
    for (const m of mons) expect(check(s, m, learn).map((i) => `${m.species}: ${i.text}`)).toEqual([]);
    const species = new Set(mons.map((m) => m.species));
    expect(species.size).toBe(mons.length);
    expect(illegal).toBeLessThan(mons.length);
  }, 120000);

  it("keeps a shiny dex shiny and counts the ones that can't be", async () => {
    const s = await open("e");
    const learn = await loadLearnsets(s);
    const { mons, plain } = livingDex(s, () => s.blank(), learn, { ...base, shiny: true, missingOnly: false });
    expect(mons.length).toBeGreaterThan(300);
    expect(mons.filter((m) => !s.isShiny(m)).map((m) => m.species)).toEqual([]);
    expect(plain).toBeGreaterThan(0);
  }, 120000);

  it("adds forms and skips what you already have", async () => {
    const s = await open("sv");
    const learn = await loadLearnsets(s);
    const plain = livingDex(s, () => s.blank(), learn, base).mons.length;
    const forms = livingDex(s, () => s.blank(), learn, { ...base, forms: true }).mons.length;
    expect(forms).toBeGreaterThan(plain);
    const first = livingDex(s, () => s.blank(), learn, base).mons[0];
    s.set({ box: 0, index: 0 }, first);
    expect(livingDex(s, () => s.blank(), learn, base).mons.some((m) => m.species === first.species)).toBe(false);
  }, 120000);
});
