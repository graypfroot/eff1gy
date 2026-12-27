import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { openSave, type Mon, type SaveFile } from "../src/lib";
import { fillable, fillPocket } from "../src/lib/fillbag";
import { History } from "../src/lib/history";
import { decryptSave } from "../src/lib/scblock/block";
import { BUILDERS } from "./all-fixtures";
import { buildSave, obj } from "./fixtures-scblock";
import { blankSV, svBlocks } from "./fixtures-sv";
import { blankZA, ZA, zaBlocks } from "./fixtures-za";

const open = (d: Uint8Array) => openSave(d, "a.sav");
const pocket = (s: SaveFile, name: string) => s.pockets.find((p) => p.name === name)!;
const apply = (s: SaveFile, name: string, qty: number) => {
  const p = pocket(s, name);
  const fill = fillPocket(s, p, qty);
  p.slots.splice(0, p.slots.length, ...fill.slots);
  return fill;
};
const amounts = (s: SaveFile, name: string) => {
  const p = pocket(s, name);
  return new Map(p.slots.filter((x) => (p.fixed ? x.qty : x.item && x.qty)).map((x) => [x.item, x.qty]));
};
const named = (s: SaveFile, name: string) => new Map([...amounts(s, name)].map(([id, q]) => [s.data.items.get(id) ?? `#${id}`, q]));
const sig = (m: Mon) => JSON.stringify([m.species, m.form, m.nickname, m.otName, m.pid, m.exp, m.moves, m.ivs, m.item]);
const rest = (s: SaveFile, skip: number) => JSON.stringify([
  s.trainer, [...s.all()].map(([m, l]) => [l.box, l.index, sig(m)]), s.boxes.map((b) => b.name), s.currentBox,
  s.pockets.map((p, i) => (i === skip ? null : p.slots.filter((x) => (p.fixed ? x.qty : x.item && x.qty)).map((x) => [x.item, x.qty]))),
]);

const BAG_KEYS: Record<string, number[]> = {
  pk8: [0x1177c2c4], pk9: [0x21c9bd44], pa9: [0x21c9bd44], pa8: [0x9fe2790a, 0x59a4d0c3, 0x8e434f0d, 0xf5d9f4a5],
};

function onlyTheBag(s: SaveFile, before: Uint8Array, after: Uint8Array, slots: number) {
  expect(after.length).toBe(before.length);
  const keys = BAG_KEYS[s.monExt];
  if (keys) {
    const a = decryptSave(before).blocks;
    const b = decryptSave(after).blocks;
    expect(b.length).toBe(a.length);
    const changed = a.flatMap((x, i) => (x.type === b[i].type && !Buffer.compare(x.data, b[i].data) ? [] : [x.key]));
    expect(changed.filter((k) => !keys.includes(k))).toEqual([]);
    return;
  }
  let n = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) n++;
  const each = s.monExt === "pb8" ? 16 : 4;
  expect(n).toBeLessThanOrEqual(slots * each * (s.gen === 2 ? 2 : 1) + 0x100);
}

async function checkAll(s: SaveFile, reopen: () => Promise<SaveFile>) {
  const before = s.export();
  for (let i = 0; i < s.pockets.length; i++) {
    for (const qty of [100, 999]) {
      const w = await reopen();
      const p = w.pockets[i];
      const list = fillable(w, p);
      if (!p.fixed && !list.length) continue;
      const had = new Map<number, number[]>();
      for (const x of p.slots) if (x.item && x.qty) had.set(x.item, [...(had.get(x.item) ?? []), x.qty]);
      const hm = (id: number) => (w.gen === 3 && id >= 339 && id <= 346) || (w.gen === 4 && id >= 420 && id <= 427);
      const other = rest(w, i);
      const fill = fillPocket(w, p, qty);
      const want = Math.min(qty, p.maxQty);
      p.slots.splice(0, p.slots.length, ...fill.slots);
      const out = w.export();
      const back = await open(out);
      expect(back.checksOk).toBe(true);
      expect(rest(back, i)).toBe(other);
      onlyTheBag(w, before, out, p.slots.length + (p.fixed ? 0 : 1));
      const got = back.pockets[i].slots.filter((x) => (p.fixed ? x.qty : x.item && x.qty));
      const expected = fill.slots.filter((x) => (p.fixed ? x.qty : x.item && x.qty));
      const sort = (l: typeof got) => l.map((x) => `${x.item}:${hm(x.item) ? 1 : x.qty}`).sort();
      expect(sort(got)).toEqual(sort(expected));
      if (p.fixed) continue;
      for (const x of got) {
        if (!list.includes(x.item)) expect(hm(x.item) ? [1] : had.get(x.item)).toContain(x.qty);
        else if (x.qty !== want) expect([1, ...(had.get(x.item) ?? [])]).toContain(x.qty);
      }
      const now = new Set(got.map((x) => x.item));
      expect(list.filter((id) => !now.has(id)).length).toBe(fill.left);
      if (fill.left) expect(fill.slots.every((x) => x.item)).toBe(true);
      const again = fillPocket(back, back.pockets[i], qty);
      expect([again.added, again.set, again.lowered, again.left]).toEqual([0, 0, 0, fill.left]);
    }
  }
}

describe("add all", () => {
  it.each(Object.keys(BUILDERS))("every pocket in %s", async (kind) => {
    const file = BUILDERS[kind]();
    await checkAll(await open(file), () => open(file));
  });

  it("keeps key items and recipes out", async () => {
    for (const make of Object.values(BUILDERS)) {
      const s = await open(make());
      for (const p of s.pockets) if (p.name === "Key Items" || p.name === "Recipes") expect(fillable(s, p)).toEqual([]);
    }
    const red = await open(BUILDERS.r());
    apply(red, "PC", 50);
    const names = [...named(red, "PC").keys()];
    expect(names).toContain("Potion");
    for (const no of ["Bicycle", "Town Map", "Safari Ball", "Super Rod", "Card Key"]) expect(names).not.toContain(no);
    const go = await open(BUILDERS.lgpe());
    apply(go, "Items", 999);
    for (const no of ["Tea", "Town Map", "Silph Scope", "TM Case", "Shiny Charm"]) expect([...named(go, "Items").keys()]).not.toContain(no);
  });

  it("fills what fits and counts what doesn't", async () => {
    const s = await open(BUILDERS.e());
    const fill = apply(s, "Items", 99);
    expect(pocket(s, "Items").slots.filter((x) => x.item && x.qty === 99).length).toBe(30);
    expect([fill.added, fill.left]).toEqual([30, fillable(s, pocket(s, "Items")).length - 30]);
  });

  it("respects 99 where the game does", async () => {
    const red = await open(BUILDERS.r());
    apply(red, "Items", 999);
    expect(new Set(amounts(red, "Items").values())).toEqual(new Set([99]));
    const fr = await open(BUILDERS.frlg());
    apply(fr, "Balls", 999);
    expect(named(fr, "Balls").get("Ultra Ball")).toBe(999);
  });

  it("gives one of things you can only have one of", async () => {
    const c = await open(BUILDERS.c());
    apply(c, "TMs & HMs", 99);
    const tm = pocket(c, "TMs & HMs").slots.map((x) => x.qty);
    expect(tm.slice(0, 50).every((q) => q === 99)).toBe(true);
    expect(tm.slice(50).every((q) => q === 1)).toBe(true);
    const hg = await open(BUILDERS.hgss());
    apply(hg, "TMs & HMs", 99);
    expect([amounts(hg, "TMs & HMs").get(328), amounts(hg, "TMs & HMs").get(420)]).toEqual([99, 1]);
    const y = await open(BUILDERS.oras());
    apply(y, "Items", 999);
    expect([named(y, "Items").get("Gengarite"), named(y, "Items").get("Ultra Ball")]).toEqual([1, 999]);
    const sw = await open(BUILDERS.swsh());
    apply(sw, "TMs & TRs", 999);
    expect([amounts(sw, "TMs & TRs").get(328), amounts(sw, "TMs & TRs").get(1130)]).toEqual([1, 999]);
  });

  it("leaves out what was never given out", async () => {
    const ball = async (kind: string, name: string) => {
      const s = await open(BUILDERS[kind]());
      apply(s, name, 999);
      return amounts(s, name);
    };
    for (const [kind, name] of [["dp", "Balls"], ["hgss", "Balls"], ["bw", "Items"], ["xy", "Items"], ["sm", "Items"], ["swsh", "Poké Balls"], ["bdsp", "Balls"], ["sv", "Poké Balls"], ["za", "Poké Balls"]]) {
      const held = await ball(kind, name);
      expect(held.get(4)).toBe(999);
      expect([kind, held.has(16), held.has(500)]).toEqual([kind, false, false]);
    }
    expect((await ball("hgss", "Balls")).get(492)).toBe(999);
    expect((await ball("xy", "Items")).has(492)).toBe(false);
    const stars = [...(await ball("swsh", "Other Items")).keys()].filter((id) => id >= 1279 && id <= 1578);
    expect(stars.length).toBe(12);
  });

  it("raises, lowers and says so", async () => {
    const s = await open(BUILDERS.usum());
    const p = pocket(s, "Medicine");
    p.slots[0] = { item: 17, qty: 600 };
    p.slots[1] = { item: 18, qty: 5 };
    const fill = fillPocket(s, p, 100);
    expect([fill.set, fill.lowered, fill.added]).toEqual([2, 1, fillable(s, p).length - 2]);
    expect(fill.slots.slice(0, 2)).toEqual([{ item: 17, qty: 100 }, { item: 18, qty: 100 }]);
    expect(p.slots[0].qty).toBe(600);
  });

  it("reuses slots left at zero instead of making a second stack", async () => {
    const s = await open(BUILDERS.usum());
    const p = pocket(s, "Medicine");
    p.slots[3] = { item: 17, qty: 4 };
    p.slots[7] = { item: 17, qty: 0 };
    apply(s, "Medicine", 999);
    expect(p.slots.filter((x) => x.item === 17)).toEqual([{ item: 17, qty: 999 }]);
  });

  it("holds back dlc items until the game has them", async () => {
    const old = await open(blankSV());
    expect(fillable(old, pocket(old, "Materials")).some((id) => id >= 2401)).toBe(false);
    const teal = await open(buildSave([...svBlocks(), obj(0x0623f549, new Uint8Array(64))].sort((a, b) => a.key - b.key)));
    expect(Math.max(...fillable(teal, pocket(teal, "Materials")))).toBe(2478);
    expect(fillable(teal, pocket(teal, "Picnic")).filter((id) => [2313, 2314].includes(id))).toEqual([2313]);
    expect(fillable(teal, pocket(teal, "Picnic")).filter((id) => id >= 2401)).toEqual(Array.from({ length: 21 }, (_, i) => 2417 + i).filter((id) => id !== 2419));
    const both = [0x0623f549, 0x0323f090].map((k) => obj(k, new Uint8Array(64)));
    const indigo = await open(buildSave([...svBlocks(), ...both].sort((a, b) => a.key - b.key)));
    apply(indigo, "Picnic", 999);
    const picnic = named(indigo, "Picnic");
    expect(["Pink Chairs", "Blueberry Tablecloth", "Blueberry Chairs", "Fiery Pick"].map((n) => picnic.get(n))).toEqual([1, 1, 1, 999]);
    const violet = await open(blankSV(51));
    expect(fillable(violet, pocket(violet, "Picnic")).filter((id) => [2313, 2314].includes(id))).toEqual([2314]);
    const za = await Promise.all([blankZA(0), blankZA(1)].map(open));
    expect(za.map((s) => fillable(s, pocket(s, "Berries")).some((id) => id >= 2651))).toEqual([false, true]);
  });

  it("doesn't offer what the game's version doesn't have yet, unless it's already there", async () => {
    const [old, updated] = await Promise.all([blankZA(0), blankZA(1)].map(open));
    expect([old, updated].map((s) => pocket(s, "Medicine").items.includes(2684))).toEqual([false, true]);
    expect([old, updated].map((s) => pocket(s, "Medicine").slots.length)).toEqual([18, 19]);
    const blocks = zaBlocks(0);
    blocks.find((b) => b.key === ZA.items)!.data.set([0, 0, 0, 0, 3, 0, 0, 0], 2684 * 0x10);
    const held = await open(buildSave(blocks));
    expect(pocket(held, "Medicine").slots.find((s) => s.item === 2684)?.qty).toBe(3);
    const fill = fillPocket(held, pocket(held, "Medicine"), 999);
    expect(fill.slots.find((s) => s.item === 2684)?.qty).toBe(3);
  });

  it("undoes", async () => {
    const s = await open(BUILDERS.sm());
    const before = s.export();
    const h = new History(s);
    apply(s, "Berries", 999);
    h.record(10_000);
    h.undo();
    expect(Buffer.compare(s.export(), before)).toBe(0);
  });
});

const root = process.env.EFF1GY_SAVES ?? "";
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = root ? walk(root).filter((f) => statSync(f).size >= 0x2000 && statSync(f).size <= 8 << 20 && !/\.(zip|rar|7z|txt|md|png|jpe?g|gif|pdf)$/i.test(f)) : [];

describe.runIf(root)("add all in real saves", () => {
  it.each(files.map((f) => [relative(root, f), f]))("%s", async (_name, path) => {
    const file = new Uint8Array(readFileSync(path));
    const s = await open(file).catch(() => null);
    if (!s || !s.checksOk) return;
    await checkAll(s, () => open(file));
  }, 60_000);
});
