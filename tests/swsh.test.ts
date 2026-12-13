import { describe, expect, it } from "vitest";
import { PK8 } from "../src/lib/scblock/pkm";
import { isPLA } from "../src/lib/pla/detect";
import { isSV } from "../src/lib/sv/detect";
import { isSwSh } from "../src/lib/swsh/detect";
import { open } from "../src/lib/swsh";
import { isZA } from "../src/lib/za/detect";
import { blockOf } from "./fixtures-scblock";
import { blankSwSh, SWSH, swshBlocks } from "./fixtures-swsh";
import { switchSuite, type Kit } from "./switch-suite";

const kit: Kit = {
  name: "Sword/Shield",
  blocks: swshBlocks,
  open,
  is: isSwSh,
  others: [isSV, isPLA, isZA],
  layout: PK8,
  shape: SWSH.shape,
  keys: SWSH,
  boxSlot: 0x158,
  partySlot: 0x158,
  countAt: 6 * 0x158,
  boxStats: true,
  version: 44,
  species: [25, 445, 143],
  trainer: { name: "Gloria", tid: 12345, sid: 54321, gender: 1, money: 3000, hours: 12, minutes: 34, seconds: 56 },
  bag: [
    { pocket: 0, item: 17, start: 5 },
    { pocket: 1, item: 4, start: 10 },
    { pocket: 3, item: 149, start: 0 },
    { pocket: 5, item: 1130, start: 0 },
    { pocket: 8, item: 78, start: 1 },
  ],
  extras: { dynamax: 10, gmax: 1 },
};

switchSuite(kit);

describe("Sword/Shield: specifics", () => {
  it("names the version", () => {
    expect(open(blankSwSh(44)).game).toBe("Sword");
    expect(open(blankSwSh(45)).game).toBe("Shield");
    expect(open(blankSwSh()).gen).toBe(8);
  });

  it("matches known stat values", () => {
    const s = open(blankSwSh());
    const m = s.blank();
    s.setSpecies(m, 445);
    s.setLevel(m, 50);
    m.ivs = [31, 31, 31, 31, 31, 31];
    m.evs = [4, 252, 0, 252, 0, 0];
    s.setNature(m, 13);
    expect(s.stats(m)).toEqual([184, 182, 115, 169, 90, 105]);
    m.statNature = 3;
    expect(s.stats(m)).toEqual([184, 200, 115, 154, 90, 105]);
    expect(m.exp).toBe(156250);

    const blissey = s.blank();
    s.setSpecies(blissey, 242);
    s.setLevel(blissey, 100);
    blissey.ivs = [0, 0, 0, 0, 0, 0];
    blissey.evs = [252, 0, 0, 0, 0, 0];
    s.setNature(blissey, 0);
    expect(s.stats(blissey)[0]).toBe(683);
    blissey.x.hyperHP = 1;
    expect(s.stats(blissey)[0]).toBe(714);

    const shedinja = s.blank();
    s.setSpecies(shedinja, 292);
    s.setLevel(shedinja, 100);
    expect(s.stats(shedinja)[0]).toBe(1);
  });

  it("knows forms, including ones with their own stats and abilities", () => {
    const s = open(blankSwSh());
    const m = s.blank();
    s.setSpecies(m, 52);
    expect(s.formOptions(m).map(([, n]) => n)).toEqual(["Normal", "Alola", "Galar"]);
    m.form = 2;
    s.fixup(m);
    expect(s.info(m)!.t).toEqual(["Steel"]);
    expect(s.abilityOptions(m).map(([, n]) => n)).toEqual(["Pickup (1)", "Tough Claws (2)", "Unnerve (H)"]);
    expect(s.info(m)!.ai).toContain(m.ability);
    s.setSpecies(m, 6);
    expect(s.formOptions(m).map(([v]) => v)).toEqual([0]);
    expect(s.data.species[13]).toBeNull();
    expect(s.data.moves[237]).toBeNull();
  });

  it("stores Dynamax level and the Gigantamax factor where the game does", () => {
    const s = open(blankSwSh());
    const m = s.blank();
    Object.assign(m.x, { dynamax: 7, gmax: 1 });
    s.set({ box: 0, index: 0 }, m);
    const out = s.export();
    const d = blockOf(out, SWSH.box).data;
    const again = open(out).boxes[0].slots[0]!;
    expect([again.x.dynamax, again.x.gmax]).toEqual([7, 1]);
    const plain = s.exportMon(again)!;
    expect(plain[0x90]).toBe(7);
    expect(plain[0x16] & 0x10).toBe(0x10);
    expect(d.length).toBe(32 * 30 * 0x158);
  });

  it("keeps bag flags with their items and packs the pocket", () => {
    const s = open(blankSwSh());
    const medicine = s.pockets[0];
    expect(medicine.slots.slice(0, 3)).toEqual([{ item: 17, qty: 5 }, { item: 23, qty: 2 }, { item: 0, qty: 0 }]);
    medicine.slots[0] = { item: 0, qty: 0 };
    medicine.slots[5] = { item: 24, qty: 999 };
    const bag = blockOf(s.export(), SWSH.items).data;
    const u32 = (o: number) => (bag[o] | (bag[o + 1] << 8) | (bag[o + 2] << 16) | (bag[o + 3] << 24)) >>> 0;
    expect(u32(0)).toBe((23 | (2 << 15) | 0x80000000) >>> 0);
    expect(u32(4)).toBe(24 | (999 << 15));
    expect(u32(8)).toBe(0);
    expect(u32(0xf0)).toBe(4 | (10 << 15));
  });
});
