import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isGen1, isGen2 } from "../src/lib/gb";
import { isGen3 } from "../src/lib/gen3";
import { isGen6 } from "../src/lib/gen6/detect";
import { isGen7 } from "../src/lib/gen7/detect";
import { DATA7, DATA_SM, open, SaveGen7 } from "../src/lib/gen7";
import { PARTY } from "../src/lib/model";
import { Aes128 } from "../src/lib/n3ds/aes";
import { signMeme, signTable, verifyMeme, verifyTable } from "../src/lib/n3ds/memecrypto";
import { crc16invert } from "../src/lib/n3ds/save";
import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import { blankGen6 } from "./fixtures-gen6";
import { blankGen7, POCKETS7, seal7, SHAPE7, sign7, SIGNATURE7, signatureOk7, TEAMS7, verify7, type Kind7 } from "./fixtures-gen7";
import { crcUsb, r16, r32, w16, w32 } from "./fixtures-n3ds";
import { custom, suite, type Variant } from "./n3ds-suite";

const KINDS: [Kind7, string][] = [["SM", "Sun"], ["USUM", "Ultra Moon"]];

function sealed(file: Uint8Array, kind: Kind7) {
  const shape = SHAPE7[kind];
  const table = file.length - 0x200 + 0x14;
  const sig = SIGNATURE7[kind].at;
  const blank = file.slice();
  blank.fill(0, sig, sig + 0x80);
  return signatureOk7(file, kind) &&
    shape.blocks.every(([o, len], i) => crcUsb(blank.subarray(o, o + len)) === r16(file, table + i * 8 + 6));
}

const variants: Variant[] = KINDS.map(([kind, game]) => ({
  kind,
  game,
  make: () => blankGen7(kind),
  shape: SHAPE7[kind],
  pockets: POCKETS7[kind],
  reseal: (file) => seal7(file, kind),
  sealed: (file) => sealed(file, kind),
}));

const packed = (id: number, qty: number, sort = 0, isNew = false) => {
  const v = (id | (qty << 10) | (sort << 20) | (isNew ? 0x40000000 : 0)) >>> 0;
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];
};

suite({
  gen: 7,
  open,
  detect: isGen7,
  variants,
  foreign: [blankGen1(), blankGen2(false), blankGen3("FRLG"), blankGen6("XY"), blankGen6("ORAS"), new Uint8Array(0x6be00), new Uint8Array(0)],
  item: (id, qty) => packed(id, qty),
});

describe("AES-128", () => {
  const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (b) => parseInt(b, 16));

  it("matches the FIPS-197 example", () => {
    const aes = new Aes128(hex("000102030405060708090a0b0c0d0e0f"));
    const cipher = aes.encrypt(hex("00112233445566778899aabbccddeeff"));
    expect(cipher).toEqual(hex("69c4e0d86a7b0430d8cdb78070b4c55a"));
    expect(aes.decrypt(cipher)).toEqual(hex("00112233445566778899aabbccddeeff"));
  });

  it("agrees with the platform implementation on random data", () => {
    for (let i = 0; i < 50; i++) {
      const key = new Uint8Array(randomBytes(16));
      const block = new Uint8Array(randomBytes(16));
      const enc = createCipheriv("aes-128-ecb", key, null).setAutoPadding(false);
      const dec = createDecipheriv("aes-128-ecb", key, null).setAutoPadding(false);
      const aes = new Aes128(key);
      expect(aes.encrypt(block)).toEqual(new Uint8Array(enc.update(block)));
      expect(aes.decrypt(block)).toEqual(new Uint8Array(dec.update(block)));
    }
  });
});

describe("save signature", () => {
  it("uses the reflected CRC-16 with inverted output for blocks", () => {
    const check = new TextEncoder().encode("123456789");
    expect(crc16invert(check)).toBe(0xb4c8);
    expect(crcUsb(check)).toBe(0xb4c8);
  });

  it("signs what an independent implementation verifies, and the reverse", () => {
    for (let i = 0; i < 12; i++) {
      const table = new Uint8Array(randomBytes(i % 2 ? 0x140 : 0x150));
      const mine = signTable(table);
      const theirs = sign7(table);
      expect(mine).toEqual(theirs);
      expect(verify7(mine, table)).toBe(true);
      expect(verifyTable(theirs, table)).toBe(true);
      const other = table.slice();
      other[i] ^= 1;
      expect(verifyTable(mine, other)).toBe(false);
      for (const at of [0, 0x1f, 0x20, 0x55, 0x7f]) {
        const forged = mine.slice();
        forged[at] ^= 0x10;
        expect(verifyTable(forged, table)).toBe(false);
        expect(verify7(forged, table)).toBe(false);
      }
    }
  });

  it("round-trips arbitrary signed messages", () => {
    for (const len of [0x60, 0x80, 0x1a3]) {
      const message = new Uint8Array(randomBytes(len));
      const signed = message.slice();
      signMeme(signed);
      const opened = verifyMeme(signed)!;
      expect(opened.subarray(0, len - 0x60)).toEqual(message.subarray(0, len - 0x60));
      expect(opened.subarray(len - 0x5f, len - 8)).toEqual(message.subarray(len - 0x5f, len - 8));
      expect(verifyMeme(new Uint8Array(randomBytes(len)))).toBeNull();
    }
    expect(verifyMeme(new Uint8Array(8))).toBeNull();
  });
});

describe.each(KINDS)("Gen 7 signature in a save (%s)", (kind) => {
  const file = blankGen7(kind);
  const { at, table } = SIGNATURE7[kind];

  it("is checked on load", () => {
    const s = open(file);
    expect(s.checks[s.checks.length - 1]).toEqual({ name: "Signature", ok: true });
    for (const o of [at, at + 0x40, file.length - 0x200 + 3]) {
      const broken = file.slice();
      broken[o] ^= 1;
      expect(open(broken).checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["Signature"]);
    }
  });

  it("is regenerated on export and verifies", () => {
    const s = open(file);
    s.set({ box: PARTY, index: 0 }, custom(s, 722, 5));
    s.trainer.money = 123456;
    const out = s.export();
    const footer = out.length - 0x200;
    expect(out.subarray(at, at + 0x80)).not.toEqual(file.subarray(at, at + 0x80));
    expect(signatureOk7(out, kind)).toBe(true);
    expect(sealed(out, kind)).toBe(true);
    expect(open(out).checksOk).toBe(true);
    expect(out.subarray(footer, footer + table)).not.toEqual(file.subarray(footer, footer + table));
    expect(out.subarray(footer + table)).toEqual(file.subarray(footer + table));
  });

  it("repairs a save whose signature is missing or stale", () => {
    const stale = file.slice();
    stale.fill(0, at, at + 0x80);
    const s = open(stale);
    expect(s.checksOk).toBe(false);
    expect(s.export()).toEqual(file);
    const wrong = file.slice();
    w16(wrong, wrong.length - 0x200 + 0x14 + 5 * 8 + 6, 0x1234);
    expect(open(wrong).export()).toEqual(file);
  });
});

describe("Gen 7 specifics", () => {
  it("does not look like any other generation", () => {
    for (const [kind] of KINDS) {
      const file = blankGen7(kind);
      expect([isGen1(file), isGen2(file), isGen3(file), isGen6(file)]).toEqual([false, false, false, false]);
    }
  });

  it("names the game from the version byte", () => {
    for (const [kind, version, game] of [["SM", 31, "Moon"], ["SM", 0, "Sun / Moon"], ["USUM", 32, "Ultra Sun"], ["USUM", 7, "Ultra Sun / Ultra Moon"]] as [Kind7, number, string][]) {
      const file = blankGen7(kind);
      file[SHAPE7[kind].status + 4] = version;
      const s = open(seal7(file, kind));
      expect(s).toBeInstanceOf(SaveGen7);
      expect(s.game).toBe(game);
      expect(s.checksOk).toBe(true);
    }
  });

  it("keeps Sun/Moon to what Sun/Moon knows", () => {
    const sm = open(blankGen7("SM"));
    const usum = open(blankGen7("USUM"));
    expect(sm.data).toBe(DATA_SM);
    expect(usum.data).toBe(DATA7);
    expect([sm.data.maxSpecies, sm.data.maxMove, sm.data.moves.length, sm.data.species.length]).toEqual([802, 719, 720, 803]);
    expect(sm.data.items.has(920)).toBe(true);
    expect(sm.data.items.has(959)).toBe(false);
    const forms = (s: typeof sm, species: number) => s.formOptions(custom(s, species, 50)).map(([, name]) => name);
    expect(forms(sm, 800)).toEqual([]);
    expect(forms(usum, 800)).toEqual(["Normal", "Dusk-Mane", "Dawn-Wings", "Ultra"]);
    expect(forms(sm, 745)).toEqual(["Midday", "Midnight"]);
    expect(forms(usum, 745)).toEqual(["Midday", "Midnight", "Dusk"]);
    expect(forms(sm, 25).length).toBe(7);
    expect(forms(sm, 778)).toEqual(["Disguised", "Busted"]);
    expect(forms(sm, 20)).toEqual(["Normal", "Alola"]);
    expect(forms(sm, 718).length).toBe(5);
    const poipole = usum.exportMon(custom(usum, 803, 40))!;
    expect(usum.importMon(poipole)!.species).toBe(803);
    expect(sm.importMon(poipole)).toBeNull();
    expect(DATA7.species[800]!.f!.length).toBe(4);
  });

  it("applies Hyper Training to stats and stores the flags", () => {
    const s = open(blankGen7("USUM"));
    expect(s.extraFields.filter((f) => f.key.startsWith("hyper")).length).toBe(6);
    const m = custom(s, 445, 100);
    m.ivs = [0, 0, 0, 0, 0, 0];
    m.evs = [0, 0, 0, 0, 0, 0];
    s.setNature(m, 0);
    expect(s.stats(m)).toEqual([326, 265, 195, 209, 165, 175]);
    Object.assign(m.x, { hyperHP: 1, hyperSpe: 1, hyperSpD: 1 });
    expect(s.stats(m)).toEqual([357, 265, 195, 240, 165, 206]);
    expect(s.exportMon(m)![0xde]).toBe(0b110001);
    s.set({ box: PARTY, index: 0 }, m);
    const next = open(s.export());
    expect(next.party[0].x).toMatchObject({ hyperHP: 1, hyperAtk: 0, hyperDef: 0, hyperSpA: 0, hyperSpD: 1, hyperSpe: 1 });
    expect(next.stats(next.party[0])).toEqual([357, 265, 195, 240, 165, 206]);
  });

  it("stores two-bit markings in their own word", () => {
    const s = open(blankGen7("SM"));
    expect(s.has("markings")).toBe(false);
    const m = custom(s, 722, 10);
    Object.assign(m.x, { markCircle: 1, markSquare: 2, markDiamond: 1 });
    s.fixup(m);
    const file = s.exportMon(m)!;
    expect(r16(file, 0x16)).toBe(1 | (2 << 4) | (1 << 10));
    expect(s.importMon(file)!.x).toMatchObject({ markCircle: 1, markTriangle: 0, markSquare: 2, markHeart: 0, markStar: 0, markDiamond: 1 });
  });

  it("has the right pockets for each pair of games", () => {
    const sm = open(blankGen7("SM"));
    const usum = open(blankGen7("USUM"));
    expect(sm.pockets.map((p) => [p.name, p.slots.length, p.maxQty])).toEqual([["Items", 430, 999], ["Medicine", 64, 999],
      ["TMs", 108, 1], ["Berries", 72, 999], ["Key Items", 184, 1], ["Z-Crystals", 30, 1]]);
    expect(usum.pockets.map((p) => [p.name, p.slots.length, p.maxQty])).toEqual([["Items", 427, 999], ["Medicine", 60, 999],
      ["TMs", 108, 1], ["Berries", 67, 999], ["Key Items", 198, 1], ["Z-Crystals", 35, 1], ["Roto Powers", 11, 999]]);
    for (const [kind, s] of [["SM", sm], ["USUM", usum]] as const) {
      const spans = POCKETS7[kind].map((o, i) => [o, o + s.pockets[i].slots.length * 4]).sort((a, b) => a[0] - b[0]);
      expect(spans[0][0]).toBe(0);
      spans.slice(1).forEach(([start], i) => expect(start).toBe(spans[i][1]));
      expect(spans[spans.length - 1][1]).toBe(SHAPE7[kind].blocks[0][1]);
      const all = s.pockets.flatMap((p) => p.items);
      expect(new Set(all).size).toBe(all.length);
      expect(all.filter((id) => !s.data.items.has(id))).toEqual([]);
      expect(s.pockets.every((p) => p.items.length <= p.slots.length)).toBe(true);
    }
    expect(Math.max(...sm.pockets.flatMap((p) => p.items))).toBeLessThanOrEqual(920);
    expect(usum.pockets[6].items.length).toBe(11);
  });

  it("keeps the sort index and new flag of bag items", () => {
    const file = blankGen7("USUM");
    const berries = POCKETS7.USUM[3];
    file.set(packed(149, 5, 3, true), berries);
    file.set(packed(150, 6, 0, false), berries + 4);
    file.set(packed(151, 7, 9, false), berries + 8);
    seal7(file, "USUM");
    const s = open(file);
    expect(s.pockets[3].slots.slice(0, 4)).toEqual([{ item: 149, qty: 5 }, { item: 150, qty: 6 }, { item: 151, qty: 7 }, { item: 0, qty: 0 }]);
    expect(s.export()).toEqual(file);
    s.pockets[3].slots[0].qty = 99;
    s.pockets[3].slots[1] = { item: 0, qty: 0 };
    s.pockets[3].slots[3] = { item: 155, qty: 1023 };
    const out = s.export();
    expect([...out.subarray(berries, berries + 16)]).toEqual(
      [...packed(149, 99, 3, true), ...packed(151, 7, 9, false), ...packed(155, 1023), 0, 0, 0, 0]);
  });

  it("keeps battle teams pointing at their Pokémon", () => {
    const base = blankGen7("SM");
    const s0 = open(base);
    s0.set({ box: 1, index: 2 }, custom(s0, 25, 50));
    s0.set({ box: 1, index: 3 }, custom(s0, 26, 50));
    s0.set({ box: 1, index: 4 }, custom(s0, 172, 50));
    const file = s0.export();
    const teams = SHAPE7.SM.boxNames + TEAMS7;
    w16(file, teams, (1 << 8) | 2);
    w16(file, teams + 2, (1 << 8) | 3);
    w16(file, teams + 4, (1 << 8) | 4);
    seal7(file, "SM");

    const s = open(file);
    expect(s.export()).toEqual(file);
    s.move({ box: 1, index: 2 }, { box: 30, index: 7 });
    s.set({ box: 1, index: 3 }, null);
    s.setLevel(s.get({ box: 1, index: 4 })!, 60);
    const out = s.export();
    expect([r16(out, teams), r16(out, teams + 2), r16(out, teams + 4), r16(out, teams + 6)]).toEqual([(30 << 8) | 7, 0xffff, (1 << 8) | 4, 0xffff]);
    expect(sealed(out, "SM")).toBe(true);
  });

  it("has era-correct game data", () => {
    expect(DATA7.maxSpecies).toBe(807);
    expect(DATA7.maxMove).toBe(728);
    expect(DATA7.species[807]!.n).toBe("Zeraora");
    expect(DATA7.species[94]!.a![0]).toBe("Cursed Body");
    expect(DATA7.species[37]!.f![1].n).toBe("Vulpix-Alola");
    expect(DATA7.species[37]!.f![1].t).toEqual(["Ice"]);
    expect(DATA7.species[25]!.f!.length).toBe(8);
    expect(DATA7.species[774]!.f!.length).toBe(14);
    expect(DATA7.species[800]!.f!.map((f) => f.n)).toEqual(["Necrozma", "Necrozma-Dusk-Mane", "Necrozma-Dawn-Wings", "Necrozma-Ultra"]);
    expect(DATA7.species[718]!.f![2].a![0]).toBe("Power Construct");
    expect(DATA7.moves[728]!.n).toBe("Clangorous Soulblaze");
    expect(DATA7.moves[622]!.n).toBe("Breakneck Blitz");
    expect(DATA7.moves[623]!.n).toBe("Breakneck Blitz");
    expect(DATA7.items.get(797)).toBe("Z-Ring");
    expect(DATA7.items.get(959)).toBe("Roto Catch");
    expect(DATA7.abilities![233]).toBe("Neuroforce");
    expect(DATA7.locations.get(30016)).toBe("Poké Pelago");
    const s = open(blankGen7("SM"));
    expect(s.lists.languages.map(([, name]) => name)).toContain("CHT");
    expect(s.lists.games.some(([id]) => id === 33)).toBe(true);
    expect(r32(blankGen7("SM"), 0x6be00 - 0x1f0)).toBe(0x42454546);
    void w32;
  });
});
