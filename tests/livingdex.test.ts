import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";
import { livingDex, placeAll } from "../src/lib/livingdex";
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

  it("makes every one in z-a legal, feebas included, and names any it can't", async () => {
    const s = await open("za");
    const learn = await loadLearnsets(s);
    const { mons, failed } = livingDex(s, () => s.blank(), learn, base);
    expect(mons.length).toBeGreaterThan(300);
    expect(failed).toEqual([]);
    for (const m of mons) expect(check(s, m, learn).map((i) => `${m.species}: ${i.text}`)).toEqual([]);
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

describe("placing a batch", () => {
  // looking at box 6 while box 2 still has room: let's go slides each new one back to box 2
  const setup = async () => {
    const s = await openSave(BUILDERS.lgpe(), "main");
    const make = (species: number) => {
      const m = s.blank();
      s.setSpecies(m, species);
      s.setLevel(m, 12);
      m.dirty = true;
      s.fixup(m);
      return m;
    };
    s.party = [make(4)];
    for (let i = 0; i < 40; i++) s.set({ box: Math.floor(i / 30), index: i % 30 }, make(4));
    const order = [5, ...s.boxes.map((_, i) => i).filter((i) => i !== 5)].flatMap((b) => s.boxes[b].slots.map((_, index) => ({ box: b, index })));
    const mons = Array.from({ length: 80 }, (_, i) => make(1 + (i % 150)));
    return { s, order, mons };
  };

  it("used to write over what it had just placed", async () => {
    const { s, order, mons } = await setup();
    const free = order.filter((l) => !s.get(l));
    let counted = 0;
    for (const m of mons) {
      s.set(free[counted], m);
      if (s.find(m)) counted++;
    }
    expect([...s.all()].length - 41).toBeLessThan(counted);
  });

  it("never overwrites and counts only what landed", async () => {
    const { s, order, mons } = await setup();
    const { placed, first } = placeAll(s, mons, order);
    expect(placed).toBe(80);
    expect([...s.all()].length).toBe(41 + 80);
    expect(mons.every((m) => s.find(m))).toBe(true);
    expect(first).not.toBeNull();
  });

  it("stops at the shared let's go limit", async () => {
    const { s, order, mons } = await setup();
    while ([...s.all()].length < 990) {
      const m = s.blank();
      s.setSpecies(m, 4);
      s.fixup(m);
      s.set(order.find((l) => !s.get(l))!, m);
    }
    const { placed } = placeAll(s, mons, order);
    expect(placed).toBe(10);
    expect([...s.all()].length).toBe(1000);
  });
});
