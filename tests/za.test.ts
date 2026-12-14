import { describe, expect, it } from "vitest";
import { encounterIssue, fixEncounter, placeEncounter } from "../src/lib/encounters";
import { PARTY } from "../src/lib/model";
import { decryptPk, PA9 } from "../src/lib/scblock/pkm";
import { isPLA } from "../src/lib/pla/detect";
import { isSV } from "../src/lib/sv/detect";
import { isSwSh } from "../src/lib/swsh/detect";
import { isZA } from "../src/lib/za/detect";
import { open } from "../src/lib/za";
import { blockOf, buildSave } from "./fixtures-scblock";
import { blankZA, ZA, zaBlocks } from "./fixtures-za";
import { planted, switchSuite, type Kit } from "./switch-suite";

const kit = (revision?: number): Kit => ({
  name: revision === undefined ? "Legends: Z-A" : "Legends: Z-A (Mega Dimension)",
  blocks: () => zaBlocks(revision),
  open,
  is: isZA,
  others: [isSwSh, isSV, isPLA],
  layout: PA9,
  shape: ZA.shape,
  keys: ZA,
  boxSlot: ZA.boxSlot,
  partySlot: ZA.partySlot,
  countAt: -1,
  boxStats: true,
  version: 52,
  species: [25, 445, 658],
  trainer: { name: "Paxton", tid: 12345, sid: 54321, gender: 1, money: 3000, hours: 12, minutes: 34, seconds: 56 },
  bag: [
    { pocket: 0, item: 17, start: 5 },
    { pocket: 1, item: 4, start: 10 },
    { pocket: 2, item: 149, start: 0 },
    { pocket: 5, item: 660, start: 0 },
    { pocket: 7, item: 632, start: 0 },
  ],
  extras: { alpha: 1, obedience: 40, scale: 255 },
});

switchSuite(kit());
switchSuite(kit(1));

describe("Legends: Z-A: specifics", () => {
  it("tells itself apart from Scarlet/Violet, which uses the same block keys", () => {
    expect(isZA(blankZA())).toBe(true);
    expect(isSV(blankZA())).toBe(false);
    const bare = buildSave(zaBlocks().filter((b) => b.key !== ZA.pokedex));
    expect(isZA(bare)).toBe(true);
    expect(isSV(bare)).toBe(false);
    const s = open(blankZA());
    expect(s.game).toBe("Legends: Z-A");
    expect(s.monExt).toBe("pa9");
  });

  it("finds the end of the party without a count byte", () => {
    const { file } = planted(kit());
    const s = open(file);
    expect(s.party.length).toBe(2);
    for (let i = 0; i < 4; i++) s.set({ box: PARTY, index: 6 }, s.blank());
    expect(s.party.length).toBe(6);
    const out = s.export();
    expect(blockOf(out, ZA.party).data.length).toBe(6 * ZA.partySlot);
    const next = open(out);
    expect(next.party.length).toBe(6);
    next.set({ box: PARTY, index: 2 }, null);
    expect(open(next.export()).party.length).toBe(5);
  });

  it("leaves the padding beside each slot alone, apart from the written markers", () => {
    for (const revision of [undefined, 2]) {
      const file = blankZA(revision);
      const s = open(file);
      s.set({ box: 4, index: 4 }, s.blank());
      s.set({ box: PARTY, index: 0 }, s.blank());
      const out = s.export();
      const dlc = revision !== undefined;

      const box = blockOf(out, ZA.box).data;
      const boxWas = blockOf(file, ZA.box).data;
      const o = (4 * 30 + 4) * ZA.boxSlot;
      const padWas = boxWas.slice(o + 0x158, o + ZA.boxSlot);
      if (dlc) padWas[0] = 1;
      expect(box.subarray(o + 0x158, o + ZA.boxSlot)).toEqual(padWas);
      expect(box.subarray(o + ZA.boxSlot)).toEqual(boxWas.subarray(o + ZA.boxSlot));
      expect(box.subarray(0, o)).toEqual(boxWas.subarray(0, o));

      const party = blockOf(out, ZA.party).data;
      const partyWas = blockOf(file, ZA.party).data.slice(0x158, ZA.partySlot);
      if (dlc) partyWas[0] = 1;
      partyWas[0x48] = 1;
      expect(party.subarray(0x158, ZA.partySlot)).toEqual(partyWas);
      expect(party.subarray(ZA.partySlot)).toEqual(blockOf(file, ZA.party).data.subarray(ZA.partySlot));
    }
  });

  it("only offers the species and forms the game has", () => {
    const s = open(blankZA());
    const names = (n: number) => (s.data.species[n] as { fn?: (string | null)[] } | null)?.fn ?? [];
    expect(s.data.species.filter(Boolean)).toHaveLength(364);
    expect(s.data.species[143]).toBeNull();
    expect(s.data.species[19]).toBeNull();
    expect(s.data.species[1000]).not.toBeNull();
    expect(names(26)).toEqual(["", "Alola", "Mega-X", "Mega-Y"]);
    expect(names(105)).toEqual(["", "Alola", null]);
    expect(names(25).filter((f) => f !== null)).toEqual([""]);
  });

  it("checks where wild Pokémon were caught", () => {
    const s = open(blankZA());
    const m = s.blank();
    s.setSpecies(m, 16);
    Object.assign(m, { originGame: 52, metLocation: 194, metLevel: 10, eggLocation: 0, fateful: false });
    expect(s.lists.locations.find(([v]) => v === 194)?.[1]).toBe("Wild Zone 1");
    expect(encounterIssue(s, m)).toBeNull();
    m.metLevel = 40;
    expect(encounterIssue(s, m)?.text).toMatch(/only has it at level/);
    s.setSpecies(m, 443);
    s.setLevel(m, 40);
    m.metLevel = 30;
    expect(encounterIssue(s, m)?.text).toMatch(/can't be found at Wild Zone 1/);
    placeEncounter(s, m);
    expect(m.metLocation).not.toBe(194);
    expect(encounterIssue(s, m)).toBeNull();
  });

  it("raises a Pokémon to the lowest level it's found at when it's too low for anywhere", () => {
    const s = open(blankZA());
    const m = s.blank();
    s.setSpecies(m, 716);
    s.setLevel(m, 10);
    Object.assign(m, { originGame: 52, metLocation: 209, metLevel: 10, eggLocation: 0, fateful: false });
    expect(encounterIssue(s, m)?.text).toMatch(/only has it at level 75/);
    fixEncounter(s, m);
    expect([m.level, m.metLevel]).toEqual([75, 75]);
    expect(encounterIssue(s, m)).toBeNull();
  });

  it("keeps play time as one running total of seconds", () => {
    const file = blankZA();
    const s = open(file);
    const read = (f: Uint8Array) => {
      const d = blockOf(f, ZA.playedSeconds).data;
      return new DataView(d.buffer, d.byteOffset).getFloat64(0, true);
    };
    expect(read(file)).toBe(45296.25);
    s.trainer.hours = 100;
    s.trainer.seconds = 1;
    expect(read(s.export())).toBe(100 * 3600 + 34 * 60 + 1 + 0.25);
  });

  it("uses the mainline stat formula and stores the alpha flag in its own byte", () => {
    const s = open(blankZA());
    const m = s.blank();
    s.setSpecies(m, 445);
    s.setLevel(m, 50);
    m.ivs = [31, 31, 31, 31, 31, 31];
    m.evs = [4, 252, 0, 252, 0, 0];
    s.setNature(m, 13);
    expect(s.stats(m)).toEqual([184, 182, 115, 169, 90, 105]);
    m.form = 1;
    expect(s.info(m)!.n).toBe("Garchomp-Mega");
    expect(s.stats(m)).toEqual([184, 222, 135, 158, 126, 115]);
    m.x.alpha = 1;
    const d = s.exportMon(m)!;
    expect(d[0x23]).toBe(1);
    expect(d[0x94]).toBe(0);
    expect(d[0xd4]).toBe(0xff);
    expect(s.formOptions(m).map(([, n]) => n)).toEqual(["Normal", "Mega", "Mega-Z"]);
  });

  it("updates item records the way the game does", () => {
    const file = blankZA();
    const s = open(file);
    expect(s.pockets.map((p) => p.name)).toEqual(["Medicine", "Poké Balls", "Berries", "Other Items", "TMs",
      "Mega Stones", "Treasures", "Key Items"]);
    s.pockets[0].slots[0] = { item: 0, qty: 0 };
    s.pockets[5].slots[0] = { item: 660, qty: 1 };
    const out = s.export();
    const bag = blockOf(out, ZA.items).data;
    const before = blockOf(file, ZA.items).data;
    const rec = (d: Uint8Array, id: number) => Array.from({ length: 4 }, (_, i) => {
      const o = id * 0x10 + i * 4;
      return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
    });
    expect(rec(bag, 17)).toEqual([0, 0, 0, 0x11223344]);
    expect(rec(bag, 660)).toEqual([7, 1, 0, 0]);
    expect(bag.subarray(3000 * 0x10)).toEqual(before.subarray(3000 * 0x10));
    let changed = 0;
    for (let id = 0; id < 3000; id++) if (rec(bag, id).join() !== rec(before, id).join()) changed++;
    expect(changed).toBe(2);
    expect(open(out).pockets[5].slots[0]).toEqual({ item: 660, qty: 1 });
  });

  it("writes cleared party slots as encrypted blanks", () => {
    const { file } = planted(kit(1));
    const s = open(file);
    s.set({ box: PARTY, index: 1 }, null);
    const party = blockOf(s.export(), ZA.party).data;
    const slot = party.subarray(ZA.partySlot, 2 * ZA.partySlot);
    expect(decryptPk(slot.slice(0, 0x158), PA9).every((b) => b === 0)).toBe(true);
    expect([slot[0x158], slot[0x1a0]]).toEqual([1, 1]);
    expect(slot.subarray(0x159, 0x1a0).every((b) => b === 0)).toBe(true);
  });
});
