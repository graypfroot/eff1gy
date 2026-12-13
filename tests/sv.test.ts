import { describe, expect, it } from "vitest";
import { PK9, TERA_NONE, TERA_STELLAR } from "../src/lib/scblock/pkm";
import { toInternal9, toNational9 } from "../src/lib/scblock/species9";
import { isPLA } from "../src/lib/pla/detect";
import { isSV } from "../src/lib/sv/detect";
import { open } from "../src/lib/sv";
import { isSwSh } from "../src/lib/swsh/detect";
import { isZA } from "../src/lib/za/detect";
import { blockOf, buildSave, ecFor, makePk } from "./fixtures-scblock";
import { blankSV, SV, svBlocks } from "./fixtures-sv";
import { switchSuite, type Kit } from "./switch-suite";

const kit: Kit = {
  name: "Scarlet/Violet",
  blocks: svBlocks,
  open,
  is: isSV,
  others: [isSwSh, isPLA, isZA],
  layout: PK9,
  shape: SV.shape,
  keys: SV,
  boxSlot: 0x158,
  partySlot: 0x158,
  countAt: 6 * 0x158,
  boxStats: true,
  version: 50,
  species: [25, 445, 143],
  trainer: { name: "Juliana", tid: 12345, sid: 54321, gender: 1, money: 3000, hours: 12, minutes: 34, seconds: 56 },
  bag: [
    { pocket: 0, item: 17, start: 5 },
    { pocket: 1, item: 4, start: 10 },
    { pocket: 3, item: 149, start: 0 },
    { pocket: 5, item: 2160, start: 0 },
    { pocket: 8, item: 1857, start: 0 },
    { pocket: 9, item: 1956, start: 0 },
  ],
  extras: { teraOrig: 12, teraOver: TERA_STELLAR, obedience: 40, scale: 255 },
};

switchSuite(kit);

describe("Scarlet/Violet: specifics", () => {
  it("names the version", () => {
    expect(open(blankSV(50)).game).toBe("Scarlet");
    expect(open(blankSV(51)).game).toBe("Violet");
    expect(open(blankSV()).gen).toBe(9);
  });

  it("converts between National Dex numbers and the internal species order", () => {
    for (let n = 1; n <= 1025; n++) expect(toNational9(toInternal9(n))).toBe(n);
    expect(toInternal9(916)).toBe(916);
    expect([toInternal9(1007), toInternal9(1008)]).toEqual([998, 999]);
    expect(new Set(Array.from({ length: 1025 }, (_, i) => toInternal9(i + 1))).size).toBe(1025);
  });

  it("reads and writes species past 916 through the internal index", () => {
    const blocks = svBlocks();
    const box = blocks.find((b) => b.key === SV.box)!.data;
    box.set(makePk(SV.shape, { ec: ecFor(5), pid: 7, species: 999, tid: 1, sid: 2, exp: 0, nickname: "Miraidon",
      ot: "Juliana", version: 51, tail: new Uint8Array(0x10) }), 0);
    const s = open(buildSave(blocks));
    const m = s.boxes[0].slots[0]!;
    expect(m.bad).toBe(false);
    expect(m.species).toBe(1008);
    expect(s.info(m)!.n).toBe("Miraidon");

    const mine = s.blank();
    s.setSpecies(mine, 1000);
    s.set({ box: 0, index: 1 }, mine);
    const out = s.export();
    expect(open(out).boxes[0].slots[1]!.species).toBe(1000);
    const plain = s.exportMon(mine)!;
    expect(plain[8] | (plain[9] << 8)).toBe(toInternal9(1000));
    expect(blockOf(out, SV.box).data.subarray(0, 0x158)).toEqual(blockOf(buildSave(blocks), SV.box).data.subarray(0, 0x158));
  });

  it("matches known stat values", () => {
    const s = open(blankSV());
    const m = s.blank();
    s.setSpecies(m, 445);
    s.setLevel(m, 50);
    m.ivs = [31, 31, 31, 31, 31, 31];
    m.evs = [4, 252, 0, 252, 0, 0];
    s.setNature(m, 13);
    expect(s.stats(m)).toEqual([184, 182, 115, 169, 90, 105]);
    m.ivs = [31, 0, 31, 31, 31, 31];
    expect(s.stats(m)[1]).toBe(166);
    m.x.hyperAtk = 1;
    expect(s.stats(m)[1]).toBe(182);
    const cresselia = s.blank();
    s.setSpecies(cresselia, 488);
    expect(s.info(cresselia)!.s).toEqual([120, 70, 110, 85, 75, 120]);
  });

  it("stores Tera Types where the game does", () => {
    const s = open(blankSV());
    const m = s.blank();
    s.setSpecies(m, 445);
    expect(m.x.teraOver).toBe(TERA_NONE);
    Object.assign(m.x, { teraOrig: 15, teraOver: 4 });
    const plain = s.exportMon(m)!;
    expect([plain[0x94], plain[0x95]]).toEqual([15, 4]);
    expect(s.extraFields.some((f) => f.key === "teraOrig" && f.options!.length === 19)).toBe(true);
    const fresh = s.exportMon(s.blank())!;
    expect(fresh[0x95]).toBe(TERA_NONE);
    expect(fresh[0xd4]).toBe(0xff);
    expect((fresh[0x22] >> 1) & 3).toBeLessThan(3);
  });

  it("knows regional forms and drops the ones the game lacks", () => {
    const s = open(blankSV());
    const m = s.blank();
    s.setSpecies(m, 128);
    expect(s.formOptions(m).map(([, n]) => n)).toEqual(["Normal", "Paldea-Combat", "Paldea-Blaze", "Paldea-Aqua"]);
    m.form = 2;
    expect(s.info(m)!.t).toEqual(["Fighting", "Fire"]);
    s.setSpecies(m, 6);
    expect(s.formOptions(m).map(([v]) => v)).toEqual([0]);
    expect(s.data.species[10]).toBeNull();
    expect(s.boxes[5].name).toBe("Box 6");
  });

  it("edits the indexed bag without disturbing other records", () => {
    const file = blankSV();
    const s = open(file);
    expect(s.pockets.map((p) => p.name)).toEqual(["Medicine", "Poké Balls", "Battle Items", "Berries", "Other Items",
      "TMs", "Treasures", "Picnic", "Key Items", "Materials"]);
    const medicine = s.pockets[0];
    expect(medicine.slots[0]).toEqual({ item: 17, qty: 5 });
    expect(medicine.slots.length).toBe(medicine.items.length);
    medicine.slots[0] = { item: 0, qty: 0 };
    medicine.slots[1] = { item: 24, qty: 7 };
    const out = s.export();
    const before = blockOf(file, SV.items).data;
    const bag = blockOf(out, SV.items).data;
    const rec = (d: Uint8Array, id: number) => Array.from({ length: 4 }, (_, i) => {
      const o = id * 0x10 + i * 4;
      return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
    });
    expect(rec(bag, 17)).toEqual([0, 0, 4, 0x11223344]);
    expect(rec(bag, 24)).toEqual([0, 7, 4, 0]);
    expect(rec(bag, 4)).toEqual(rec(before, 4));
    let changed = 0;
    for (let id = 0; id < 3000; id++) if (rec(bag, id).join() !== rec(before, id).join()) changed++;
    expect(changed).toBe(2);
    expect(open(out).pockets[0].slots.filter((x) => x.qty)).toEqual([{ item: 24, qty: 7 }]);
  });
});
