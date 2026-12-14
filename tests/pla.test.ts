import { describe, expect, it } from "vitest";
import { encounterIssue } from "../src/lib/encounters";
import { PA8 } from "../src/lib/scblock/pkm";
import { isPLA } from "../src/lib/pla/detect";
import { open } from "../src/lib/pla";
import { isSV } from "../src/lib/sv/detect";
import { isSwSh } from "../src/lib/swsh/detect";
import { isZA } from "../src/lib/za/detect";
import { blockOf } from "./fixtures-scblock";
import { blankPLA, PLA, plaBlocks } from "./fixtures-pla";
import { switchSuite, type Kit } from "./switch-suite";

const kit: Kit = {
  name: "Legends: Arceus",
  blocks: plaBlocks,
  open,
  is: isPLA,
  others: [isSwSh, isSV, isZA],
  layout: PA8,
  shape: PLA.shape,
  keys: PLA,
  boxSlot: 0x168,
  partySlot: 0x178,
  countAt: 6 * 0x178,
  boxStats: false,
  version: 47,
  species: [25, 445, 143],
  trainer: { name: "Akari", tid: 12345, sid: 54321, gender: 1, money: 3000, hours: 12, minutes: 34, seconds: 56 },
  bag: [
    { pocket: 0, item: 17, start: 5 },
    { pocket: 0, item: 1611, start: 10 },
    { pocket: 1, item: 632, start: 1 },
    { pocket: 2, item: 1125, start: 0 },
    { pocket: 3, item: 1640, start: 0 },
  ],
  extras: { alpha: 1, noble: 0, gvHP: 10, gvAtk: 3, gvDef: 0, gvSpe: 7, gvSpA: 1, gvSpD: 10, alphaMove: 416, scale: 255 },
};

switchSuite(kit);

describe("Legends: Arceus: specifics", () => {
  it("uses the larger Pokémon layout and bare box slots", () => {
    const s = open(blankPLA());
    expect(s.game).toBe("Legends: Arceus");
    expect(s.monExt).toBe("pa8");
    expect([PA8.stored, PA8.party]).toEqual([0x168, 0x178]);
    const m = s.blank();
    s.set({ box: 0, index: 0 }, m);
    s.set({ box: -1, index: 0 }, s.blank());
    const out = s.export();
    expect(blockOf(out, PLA.box).data.length).toBe(32 * 30 * 0x168);
    expect(blockOf(out, PLA.party).data[6 * 0x178]).toBe(1);
    expect(s.exportMon(m)!.length).toBe(0x178);
  });

  it("puts moves near the front of the structure", () => {
    const s = open(blankPLA());
    const m = s.blank();
    s.setMove(m, 0, 33);
    s.setMove(m, 1, 98);
    m.pp = [35, 30, 0, 0];
    m.x.alphaMove = 98;
    m.xs.mastered = "00000000000000FF";
    m.xs.purchased = "8000000000000001";
    const d = s.exportMon(m)!;
    expect([d[0x54] | (d[0x55] << 8), d[0x56] | (d[0x57] << 8)]).toEqual([33, 98]);
    expect([d[0x5c], d[0x5d]]).toEqual([35, 30]);
    expect(d[0x3e] | (d[0x3f] << 8)).toBe(98);
    expect([d[0x15d], d[0x15e], d[0x155], d[0x15c]]).toEqual([0xff, 0, 1, 0x80]);
    expect(d[0xf8]).toBe(0xff);
    const back = s.importMon(d)!;
    expect([back.xs.mastered, back.xs.purchased]).toEqual(["00000000000000FF", "8000000000000001"]);
    back.xs.mastered = "not hex";
    expect(s.exportMon(back)).toEqual(d);
  });

  it("stores the alpha flag and effort levels where the game does", () => {
    const s = open(blankPLA());
    const m = s.blank();
    Object.assign(m.x, { alpha: 1, gvHP: 10, gvAtk: 1, gvDef: 2, gvSpe: 3, gvSpA: 4, gvSpD: 5 });
    const d = s.exportMon(m)!;
    expect(d[0x16] & 0x20).toBe(0x20);
    expect([...d.subarray(0xa4, 0xaa)]).toEqual([10, 1, 2, 3, 4, 5]);
    expect(s.extraFields.filter((f) => f.key.startsWith("gv")).length).toBe(6);
  });

  it("uses the Legends: Arceus stat formula", () => {
    const s = open(blankPLA());
    const m = s.blank();
    s.setSpecies(m, 493);
    s.setLevel(m, 100);
    m.ivs = [31, 31, 31, 31, 31, 31];
    s.setNature(m, 0);
    expect(s.stats(m)).toEqual([398, 298, 298, 298, 298, 298]);
    for (const k of ["gvHP", "gvAtk", "gvDef", "gvSpe", "gvSpA", "gvSpD"]) m.x[k] = 10;
    expect(s.stats(m)).toEqual([490, 390, 390, 390, 390, 390]);
    m.ivs = [0, 0, 0, 0, 0, 0];
    for (const k of ["gvHP", "gvAtk", "gvDef", "gvSpe", "gvSpA", "gvSpD"]) m.x[k] = 1;
    expect(s.stats(m)).toEqual([389, 289, 289, 289, 289, 289]);
    s.setNature(m, 3);
    expect(s.stats(m)).toEqual([389, 49 + 264, 289, 289, 49 + 216, 289]);

    const pikachu = s.blank();
    s.setSpecies(pikachu, 25);
    s.setLevel(pikachu, 50);
    pikachu.ivs = [31, 25, 20, 26, 0, 19];
    s.setNature(pikachu, 0);
    Object.assign(pikachu.x, { gvHP: 0, gvAtk: 0, gvDef: 0, gvSpe: 0, gvSpA: 0, gvSpD: 0 });
    expect(s.stats(pikachu)).toEqual([131, 99, 78, 151, 86, 86]);
  });

  it("checks which area a Pokémon was caught in", () => {
    const s = open(blankPLA());
    const m = s.blank();
    s.setSpecies(m, 431);
    Object.assign(m, { originGame: 47, metLocation: 7, metLevel: 20, eggLocation: 0, fateful: false });
    expect(s.lists.locations.find(([v]) => v === 7)?.[1]).toBe("Obsidian Fieldlands");
    expect(encounterIssue(s, m)?.text).toMatch(/can't be found at Obsidian Fieldlands/);
    m.metLocation = 9;
    expect(encounterIssue(s, m)).toBeNull();
  });

  it("knows Hisuian forms", () => {
    const s = open(blankPLA());
    const m = s.blank();
    s.setSpecies(m, 58);
    expect(s.formOptions(m).map(([, n]) => n)).toEqual(["Hisui"]);
    expect(m.form).toBe(1);
    expect(s.info(m)!.t).toEqual(["Fire", "Rock"]);
    expect(s.data.species[899]!.n).toBe("Wyrdeer");
    expect(s.data.maxSpecies).toBe(905);
    expect(s.data.species.filter(Boolean)).toHaveLength(242);
    expect(s.data.species[1]).toBeNull();
  });

  it("sizes the satchel by its upgrades and writes 4-byte item slots", () => {
    const file = blankPLA();
    const s = open(file);
    expect(s.pockets.map((p) => [p.name, p.slots.length])).toEqual(
      [["Satchel", 24], ["Key Items", 100], ["Item Storage", 180], ["Recipes", 70]]);
    s.pockets[0].slots[0] = { item: 0, qty: 0 };
    s.pockets[0].slots[9] = { item: 23, qty: 300 };
    s.pockets[2].slots[0] = { item: 1125, qty: 999 };
    const out = s.export();
    expect([...blockOf(out, PLA.itemRegular).data.subarray(0, 12)]).toEqual([0x4b, 0x06, 10, 0, 23, 0, 0x2c, 0x01, 0, 0, 0, 0]);
    expect([...blockOf(out, PLA.itemStored).data.subarray(0, 4)]).toEqual([0x65, 0x04, 0xe7, 0x03]);
    expect(blockOf(out, PLA.itemKey).data).toEqual(blockOf(file, PLA.itemKey).data);
    expect(blockOf(out, PLA.itemFavorite).data).toEqual(blockOf(file, PLA.itemFavorite).data);
  });
});
