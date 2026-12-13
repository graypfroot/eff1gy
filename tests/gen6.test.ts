import { describe, expect, it } from "vitest";
import { isGen1, isGen2 } from "../src/lib/gb";
import { isGen3 } from "../src/lib/gen3";
import { crc16ccitt } from "../src/lib/hash";
import { isGen6 } from "../src/lib/gen6/detect";
import { DATA6, DATA_XY, open, SaveGen6 } from "../src/lib/gen6";
import { isGen7 } from "../src/lib/gen7/detect";
import { expand } from "../src/lib/n3ds/save";
import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import { blankGen6, POCKETS6, BAG6, resum6, SHAPE6, type Kind6 } from "./fixtures-gen6";
import { blankGen7 } from "./fixtures-gen7";
import { crcCcitt, r16, w16 } from "./fixtures-n3ds";
import { custom, suite, type Variant } from "./n3ds-suite";

const KINDS: [Kind6, string][] = [["XY", "X"], ["ORAS", "Omega Ruby"]];

const variants: Variant[] = KINDS.map(([kind, game]) => ({
  kind,
  game,
  make: () => blankGen6(kind),
  shape: SHAPE6[kind],
  pockets: POCKETS6[kind].map((o) => BAG6 + o),
  reseal: (file) => resum6(file, kind),
  sealed: (file) => {
    const table = file.length - 0x200 + 0x14;
    return SHAPE6[kind].blocks.every(([o, len], i) => crcCcitt(file.subarray(o, o + len)) === r16(file, table + i * 8 + 6));
  },
}));

suite({
  gen: 6,
  open,
  detect: isGen6,
  variants,
  foreign: [blankGen1(), blankGen2(true), blankGen3("E"), blankGen7("SM"), blankGen7("USUM"), new Uint8Array(0x65600), new Uint8Array(0)],
  item: (id, qty) => [id & 0xff, id >> 8, qty & 0xff, qty >> 8],
});

describe("Gen 6 specifics", () => {
  it("does not look like any other generation", () => {
    for (const [kind] of KINDS) {
      const file = blankGen6(kind);
      expect([isGen1(file), isGen2(file), isGen3(file), isGen7(file)]).toEqual([false, false, false, false]);
    }
  });

  it("uses CRC-16/CCITT-FALSE for its blocks", () => {
    const check = new TextEncoder().encode("123456789");
    expect(crc16ccitt(check)).toBe(0x29b1);
    expect(crcCcitt(check)).toBe(0x29b1);
  });

  it("names the game from the version byte", () => {
    for (const [kind, version, game] of [["XY", 25, "Y"], ["XY", 0, "X / Y"], ["ORAS", 26, "Alpha Sapphire"], ["ORAS", 99, "Omega Ruby / Alpha Sapphire"]] as [Kind6, number, string][]) {
      const file = blankGen6(kind);
      file[SHAPE6[kind].status + 4] = version;
      const s = open(resum6(file, kind));
      expect(s).toBeInstanceOf(SaveGen6);
      expect(s.game).toBe(game);
      expect(s.checksOk).toBe(true);
      expect(s.blank().originGame).toBe(version === 25 || version === 26 ? version : kind === "XY" ? 24 : 26);
    }
  });

  it("stores six on/off markings and the Gen 4 encounter type", () => {
    const s = open(blankGen6("XY"));
    expect(s.has("markings")).toBe(true);
    expect(s.extraFields.map((f) => f.key)).toContain("encounterType");
    expect(s.extraFields.map((f) => f.key)).not.toContain("hyperHP");
    const m = custom(s, 133, 25);
    m.markings = 0b010011;
    m.x.encounterType = 9;
    const file = s.exportMon(m)!;
    expect(file[0x2a]).toBe(0b010011);
    expect(file[0xde]).toBe(9);
    m.ivs = [0, 0, 0, 0, 0, 0];
    const before = s.stats(m);
    m.x.hyperHP = 1;
    expect(s.stats(m)).toEqual(before);
  });

  it("has the right pockets for each pair of games", () => {
    const xy = open(blankGen6("XY"));
    const oras = open(blankGen6("ORAS"));
    expect(xy.pockets.map((p) => [p.name, p.slots.length, p.maxQty])).toEqual(
      [["Items", 400, 999], ["Key Items", 96, 1], ["TMs & HMs", 106, 1], ["Medicine", 64, 999], ["Berries", 72, 999]]);
    expect(oras.pockets.map((p) => p.slots.length)).toEqual([400, 96, 108, 64, 72]);
    for (const [kind, s] of [["XY", xy], ["ORAS", oras]] as const) {
      const end = POCKETS6[kind].map((o, i) => o + s.pockets[i].slots.length * 4);
      expect(end.slice(0, 4)).toEqual(POCKETS6[kind].slice(1));
      expect(end[4]).toBe(SHAPE6[kind].blocks[1][1]);
    }
    for (const s of [xy, oras]) {
      const all = s.pockets.flatMap((p) => p.items);
      expect(new Set(all).size).toBe(all.length);
      expect(all.filter((id) => !s.data.items.has(id))).toEqual([]);
    }
    expect(Math.max(...xy.pockets.flatMap((p) => p.items))).toBeLessThanOrEqual(717);
    expect(oras.pockets[2].items).toContain(737);
    expect(xy.pockets[2].items).not.toContain(737);
    expect(xy.pockets[0].items).toContain(65);
    expect(oras.pockets[3].items).toContain(65);
    expect(expand("1-3,7,10-11")).toEqual([1, 2, 3, 7, 10, 11]);
  });

  it("has era-correct game data", () => {
    expect(DATA6.maxSpecies).toBe(721);
    expect(DATA6.maxMove).toBe(621);
    expect(DATA6.species[700]!.n).toBe("Sylveon");
    expect(DATA6.species[700]!.t).toEqual(["Fairy"]);
    expect(DATA6.species[25]!.s).toEqual([35, 55, 40, 90, 50, 50]);
    expect(DATA6.species[94]!.a![0]).toBe("Levitate");
    expect(DATA6.species[25]!.f!.map((f) => f.n)).toContain("Pikachu-Libre");
    expect(DATA6.species[666]!.f!.length).toBe(20);
    expect(DATA6.species[666]!.f![6].n).toBe("Vivillon-Meadow");
    expect(DATA6.species[383]!.f![1].n).toBe("Groudon-Primal");
    expect(DATA6.species[383]!.f![1].t).toEqual(["Ground", "Fire"]);
    expect(DATA6.moves[621]!.n).toBe("Hyperspace Fury");
    expect(DATA6.moves[33]).toEqual({ n: "Tackle", t: "Normal", pp: 35 });
    expect(DATA6.items.get(1)).toBe("Master Ball");
    expect(DATA6.items.get(775)).toBe("Eon Flute");
    expect(DATA6.abilities![191]).toBe("Delta Stream");
    expect(DATA6.locations.get(6)).toBe("Vaniville Town");
    expect(DATA6.locations.get(30002)).toBe("Link Trade");
  });

  it("keeps X/Y to what X/Y knows", () => {
    const xy = open(blankGen6("XY"));
    const oras = open(blankGen6("ORAS"));
    expect(xy.data).toBe(DATA_XY);
    expect(oras.data).toBe(DATA6);
    expect([xy.data.maxSpecies, xy.data.maxMove, xy.data.moves.length]).toEqual([721, 617, 618]);
    expect(xy.data.items.has(717)).toBe(true);
    expect(xy.data.items.has(775)).toBe(false);
    expect(xy.data.abilities!.length).toBe(189);
    const forms = (s: typeof xy, species: number) => s.formOptions(custom(s, species, 50)).map(([, name]) => name);
    expect(forms(xy, 25)).toEqual([]);
    expect(forms(oras, 25).length).toBe(7);
    expect(forms(xy, 254)).toEqual([]);
    expect(forms(oras, 254)).toEqual(["Normal", "Mega"]);
    expect(forms(xy, 6)).toEqual(["Normal", "Mega-X", "Mega-Y"]);
    expect(forms(xy, 383)).toEqual([]);
    expect(forms(xy, 666).length).toBe(20);
    expect(forms(xy, 678)).toEqual(["M", "F"]);
    expect(DATA6.species[25]!.f!.length).toBe(7);
    expect(DATA6.moves.length).toBe(622);
  });

  it("writes item and quantity as two 16-bit words", () => {
    const s = open(blankGen6("ORAS"));
    s.pockets[4].slots[0] = { item: 149, qty: 600 };
    const out = s.export();
    const o = BAG6 + POCKETS6.ORAS[4];
    expect([r16(out, o), r16(out, o + 2)]).toEqual([149, 600]);
    w16(out, o + 2, 601);
    expect(open(out).checksOk).toBe(false);
  });
});
