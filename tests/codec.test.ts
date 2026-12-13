import { beforeAll, describe, expect, it } from "vitest";
import { openSave, PARTY, SaveGen1, SaveGen2, SaveGen3, type Mon, type SaveFile } from "../src/lib";
import { decode3, pack3, rollPid, shiny3, gender3 } from "../src/lib/gen3";
import { decodeText, encodeText, GB, GBA } from "../src/lib/text";
import { blankGen1, blankGen2, blankGen3, type Kind3 } from "./fixtures";

function view(m: Mon | null) {
  if (!m) return null;
  const { raw, rawOt, rawNick, rawParty, dirty, hp, ...rest } = m;
  void raw; void rawOt; void rawNick; void rawParty; void dirty; void hp;
  return rest;
}

function state(s: SaveFile) {
  return {
    trainer: s.trainer,
    party: s.party.map(view),
    boxes: s.boxes.map((b) => ({ name: b.name, slots: b.slots.map(view) })),
    pockets: s.pockets.map((p) => p.slots.filter((x) => x.item && x.qty)),
    currentBox: s.currentBox,
  };
}

async function reopen(s: SaveFile) {
  const out = s.export();
  return { out, next: await openSave(out, "x.sav") };
}

function custom(s: SaveFile, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.evs = s.gen === 3 ? [252, 0, 4, 252, 0, 0] : [65535, 1000, 2000, 3000, 4000, 4000];
  if (s.gen >= 2) { m.item = 30; m.friendship = 200; }
  s.fixup(m);
  return m;
}

describe("text", () => {
  it("round-trips names", async () => {
    for (const cs of [GB, GBA]) {
      const bytes = encodeText(cs, "Mr. Mime♂", 11, 10);
      expect(decodeText(cs, bytes, 0, 11)).toBe("Mr. Mime♂");
    }
  });
});

describe("stat formulas", () => {
  it("matches known Gen 3 values", async () => {
    const s = await openSave(blankGen3("E"), "e.sav") as SaveGen3;
    const blaziken = s.blank();
    s.setSpecies(blaziken, 257);
    s.setLevel(blaziken, 50);
    blaziken.ivs = [31, 31, 31, 31, 31, 31];
    blaziken.evs = [0, 252, 0, 0, 0, 0];
    s.setNature(blaziken, 3);
    expect(s.stats(blaziken)[1]).toBe(189);
    const blissey = s.blank();
    s.setSpecies(blissey, 242);
    s.setLevel(blissey, 100);
    blissey.ivs = [31, 31, 31, 31, 31, 31];
    blissey.evs = [252, 0, 0, 0, 0, 0];
    expect(s.stats(blissey)[0]).toBe(714);
    expect(blissey.exp).toBe(800000);
  });

  it("matches known Gen 1 values", async () => {
    const s = await openSave(blankGen1(), "r.sav");
    const m = s.blank();
    s.setSpecies(m, 150);
    s.setLevel(m, 100);
    m.ivs = [0, 15, 15, 15, 15, 15];
    m.evs = [65535, 65535, 65535, 65535, 65535, 65535];
    s.fixup(m);
    expect(m.ivs[0]).toBe(15);
    expect(s.stats(m)).toEqual([415, 318, 278, 358, 406, 406]);
    expect(m.exp).toBe(1250000);
  });
});

describe("Gen 3 Pokémon", () => {
  let s: SaveGen3;
  beforeAll(async () => { s = await openSave(blankGen3("E"), "e.sav") as SaveGen3; });

  it("round-trips through every substructure order", async () => {
    const seen = new Set<number>();
    for (let i = 0; seen.size < 24 && i < 5000; i++) {
      const m = custom(s, 1 + (i * 37) % 386, 1 + (i % 100));
      m.nickname = "Test-" + (i % 10);
      seen.add(m.pid % 24);
      const box = decode3(pack3(m, false), false)!;
      expect(box.bad).toBe(false);
      expect(view(box)).toEqual(view(m));
      const party = decode3(pack3(m, true), true)!;
      expect(view(party)).toEqual(view(m));
      expect(party.raw![0x54]).toBe(m.level);
      expect(pack3(party, true)).toEqual(party.raw);
      expect(pack3(party, false)).toEqual(box.raw);
    }
    expect(seen.size).toBe(24);
  });

  it("flags corrupted data instead of decoding it", async () => {
    const bytes = pack3(custom(s, 25, 20), false).slice();
    bytes[40] ^= 0xff;
    const m = decode3(bytes, false)!;
    expect(m.bad).toBe(true);
    expect(pack3(m, false)).toEqual(bytes);
  });

  it("rolls personality values to order", async () => {
    const m = custom(s, 280, 30);
    for (let nature = 0; nature < 25; nature += 6) {
      for (const g of ["M", "F"] as const) {
        for (const shiny of [false, true]) {
          m.pid = rollPid(m, { nature, gender: g, shiny });
          expect(m.pid % 25).toBe(nature);
          expect(gender3(m)).toBe(g);
          expect(shiny3(m)).toBe(shiny);
        }
      }
    }
  });
});

describe.each(["RS", "E", "FRLG"] as Kind3[])("Gen 3 save (%s)", (kind) => {
  const file = blankGen3(kind);

  it("is recognised with valid checksums", async () => {
    const s = await openSave(file, "a.sav") as SaveGen3;
    expect(s).toBeInstanceOf(SaveGen3);
    expect(s.kind).toBe(kind);
    expect(s.checksOk).toBe(true);
    expect(s.trainer).toMatchObject({ name: "ABC", tid: 12345, sid: 54321, money: 3000 });
  });

  it("exports an untouched save byte for byte", async () => {
    expect((await openSave(file, "a.sav")).export()).toEqual(file);
  });

  it("carries edits through export and reload", async () => {
    const s = await openSave(file, "a.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 255, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 384, 70));
    s.set({ box: 0, index: 0 }, custom(s, 151, 100));
    s.set({ box: 13, index: 29 }, custom(s, 386, 42));
    s.setShiny(s.get({ box: 13, index: 29 })!, true);
    s.boxes[3].name = "STUFF";
    s.currentBox = 5;
    Object.assign(s.trainer, { name: "RED", money: 999999, coins: 1234, hours: 99, minutes: 59, seconds: 58, gender: 1 });
    s.pockets[0].slots[0] = { item: 13, qty: 42 };
    s.pockets[2].slots[0] = { item: 1, qty: 99 };
    s.pockets[5].slots[3] = { item: 200, qty: 500 };
    const before = state(s);
    const { out, next } = await reopen(s);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 13, index: 29 })!)).toBe(true);
    expect(out.subarray(0, 0xe000)).toEqual(file.subarray(0, 0xe000));
    expect(next.export()).toEqual(out);
  });

  it("moves between party and boxes", async () => {
    const s = await openSave(file, "a.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 1, 10));
    s.set({ box: 2, index: 4 }, custom(s, 4, 20));
    const a = (await reopen(s)).next;
    a.move({ box: 2, index: 4 }, { box: PARTY, index: 1 });
    a.move({ box: PARTY, index: 0 }, { box: 2, index: 5 });
    a.move({ box: PARTY, index: 0 }, { box: 0, index: 0 });
    const b = (await reopen(a)).next;
    expect(b.party.map((m) => m.species)).toEqual([4]);
    expect(b.get({ box: 2, index: 5 })!.species).toBe(1);
    expect(b.get({ box: 2, index: 4 })).toBeNull();
    expect(b.party[0].raw![0x54]).toBe(20);
    expect(b.checksOk).toBe(true);
  });
});

describe("Gen 1 save", () => {
  const file = blankGen1();

  it("is recognised and exports untouched", async () => {
    const s = await openSave(file, "r.sav");
    expect(s).toBeInstanceOf(SaveGen1);
    expect(s.checksOk).toBe(true);
    expect(s.trainer).toMatchObject({ name: "ABC", tid: 12345 });
    expect(s.export()).toEqual(file);
  });

  it("carries edits through export and reload", async () => {
    const s = await openSave(file, "r.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 25, 12));
    s.set({ box: PARTY, index: 1 }, custom(s, 150, 70));
    s.set({ box: 0, index: 0 }, custom(s, 151, 100));
    s.set({ box: 0, index: 1 }, custom(s, 112, 44));
    Object.assign(s.trainer, { name: "RED", money: 123456, coins: 9876, hours: 12, minutes: 34, seconds: 56 });
    s.pockets[0].slots[0] = { item: 4, qty: 20 };
    s.pockets[1].slots[1] = { item: 40, qty: 99 };
    const before = state(s);
    const { out, next } = await reopen(s);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.export()).toEqual(out);
    expect(out[0x284c] & 0x80).toBe(0);
  });

  it("initialises storage when another box is used", async () => {
    const s = await openSave(file, "r.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 7, 9));
    s.set({ box: 7, index: 3 }, custom(s, 94, 55));
    const before = state(s);
    const { out, next } = await reopen(s);
    expect(out[0x284c] & 0x80).toBe(0x80);
    expect(s.find(s.boxes[7].slots[0]!)).toEqual({ box: 7, index: 0 });
    expect(next.get({ box: 7, index: 0 })!.species).toBe(94);
    expect(state(next)).toEqual(before);
    next.move({ box: 7, index: 0 }, { box: 11, index: 0 });
    expect((await reopen(next)).next.get({ box: 11, index: 0 })!.species).toBe(94);
  });
});

describe.each([false, true])("Gen 2 save (crystal=%s)", (crystal) => {
  const file = blankGen2(crystal);

  it("is recognised and exports untouched", async () => {
    const s = await openSave(file, "g.sav");
    expect(s).toBeInstanceOf(SaveGen2);
    expect(s.game).toBe(crystal ? "Crystal" : "Gold / Silver");
    expect(s.checksOk).toBe(true);
    expect(s.boxes[2].name).toBe("BOX3");
    expect(s.export()).toEqual(file);
  });

  it("carries edits through export and reload", async () => {
    const s = await openSave(file, "g.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 155, 12));
    s.set({ box: PARTY, index: 1 }, custom(s, 249, 70));
    s.set({ box: 0, index: 0 }, custom(s, 251, 100));
    s.set({ box: 9, index: 0 }, custom(s, 201, 44));
    const shiny = s.get({ box: 9, index: 0 })!;
    s.setShiny(shiny, true);
    s.boxes[9].name = "UNOWN";
    Object.assign(s.trainer, { name: "GOLD", money: 654321, coins: 4321, hours: 300, minutes: 1, seconds: 2 });
    if (crystal) s.trainer.gender = 1;
    s.pockets[0].slots[0] = { item: 18, qty: 20 };
    s.pockets[1].slots[0] = { item: 7, qty: 1 };
    s.pockets[2].slots[0] = { item: 1, qty: 5 };
    s.pockets[3].slots[2] = { item: 3, qty: 7 };
    s.pockets[4].slots[0] = { item: 32, qty: 99 };
    const before = state(s);
    const { out, next } = await reopen(s);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 9, index: 0 })!)).toBe(true);
    expect(next.export()).toEqual(out);
  });

  it("writes the backup copy where the game reads it", async () => {
    const s = await openSave(file, "g.sav");
    s.trainer.money = 123456;
    const out = s.export();
    const pieces = crystal ? [[0x2009, 0x2b83, 0x1209]] : [[0x2009, 0x222f, 0x15c7], [0x222f, 0x23d9, 0x3d96], [0x23d9, 0x2856, 0x0c6b], [0x2856, 0x288a, 0x7e39], [0x288a, 0x2d69, 0x10e8]];
    for (const [from, to, dest] of pieces) expect(out.subarray(dest, dest + to - from)).toEqual(out.subarray(from, to));
    if (!crystal) expect(out.subarray(0x3d69, 0x3d96)).toEqual(file.subarray(0x3d69, 0x3d96));
  });
});

describe.each(["RS", "E", "FRLG"] as Kind3[])("Gen 3 party (%s)", (kind) => {
  it("keeps the party count and team where the game does", async () => {
    const s = await openSave(blankGen3(kind), "p.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 25, 10));
    s.set({ box: PARTY, index: 1 }, custom(s, 133, 20));
    const out = s.export();
    const index = (n: number) => new DataView(out.buffer).getUint32(n * 0xe000 + 0xffc, true);
    const slot = index(1) > index(0) ? 1 : 0;
    const at = [...Array(14).keys()].map((i) => slot * 0xe000 + i * 0x1000).find((o) => out[o + 0xff4] === 1)!;
    const count = kind === "FRLG" ? 0x34 : 0x234;
    expect(out[at + count]).toBe(2);
    expect(decode3(out.subarray(at + count + 4, at + count + 4 + 100), true)!.species).toBe(25);
  });
});

describe("Gen 3 .pk3 files", () => {
  it("round-trips a Pokémon through a decrypted .pk3", async () => {
    const s = await openSave(blankGen3("FRLG"), "f.sav") as SaveGen3;
    const m = custom(s, 149, 55);
    m.nickname = "Nessie";
    const file = s.exportMon(m)!;
    expect(file.length).toBe(80);
    expect(file[32] | (file[33] << 8)).toBe(149);
    const back = s.importMon(file)!;
    expect(view(back)).toEqual(view(m));
    expect(view(s.importMon(pack3(m, false))!)).toEqual(view(m));
    expect(s.importMon(new Uint8Array(80).fill(7))).toBeNull();
    expect(s.importMon(new Uint8Array(33))).toBeNull();
  });
});

describe("box tools", () => {
  it.each([["Gen 1", () => blankGen1()], ["Gen 3", () => blankGen3("E")]])("sorts and clears a %s box", async (_name, build) => {
    const s = await openSave(build(), "a.sav");
    s.set({ box: PARTY, index: 0 }, custom(s, 4, 10));
    [150, 25, 1, 94, 25].forEach((species, i) => s.set({ box: 0, index: i }, custom(s, species, 10 + i)));
    s.sortBox(0);
    expect(s.boxes[0].slots.slice(0, 6).map((m) => m?.species ?? 0)).toEqual([1, 25, 25, 94, 150, 0]);
    expect(s.boxes[0].slots.slice(1, 3).map((m) => m!.level)).toEqual([14, 11]);
    const after = (await reopen(s)).next;
    expect(after.boxes[0].slots.filter(Boolean).length).toBe(5);
    after.clearBox(0);
    expect(after.boxes[0].slots.every((m) => m === null)).toBe(true);
    expect((await reopen(after)).next.boxes[0].slots.every((m) => m === null)).toBe(true);
  });
});

describe("Pokédex registration", () => {
  const bit = (d: Uint8Array, ofs: number, species: number) => (d[ofs + ((species - 1) >> 3)] >> ((species - 1) & 7)) & 1;

  it("registers added Pokémon in Gen 1 and Gen 2", async () => {
    for (const [build, caught, seen] of [[blankGen1, 0x25a3, 0x25b6], [() => blankGen2(false), 0x2a4c, 0x2a6c], [() => blankGen2(true), 0x2a27, 0x2a47]] as const) {
      const s = await openSave(build(), "a.sav");
      s.set({ box: PARTY, index: 0 }, custom(s, 25, 10));
      s.set({ box: 0, index: 0 }, custom(s, 150, 70));
      const { out, next } = await reopen(s);
      for (const species of [25, 150]) expect([bit(out, caught, species), bit(out, seen, species)]).toEqual([1, 1]);
      expect(bit(out, caught, 1)).toBe(0);
      expect(next.checksOk).toBe(true);
      expect(next.export()).toEqual(out);
    }
  });

  it.each(["RS", "E", "FRLG"] as Kind3[])("registers added Pokémon in Gen 3 (%s) in all three places", async (kind) => {
    const s = await openSave(blankGen3(kind), "a.sav") as SaveGen3;
    s.set({ box: PARTY, index: 0 }, custom(s, 386, 50));
    s.set({ box: 2, index: 5 }, custom(s, 201, 20));
    const { out, next } = await reopen(s);
    expect(next.checksOk).toBe(true);
    const sector = (id: number) => {
      for (let i = 0; i < 14; i++) {
        const o = 0xe000 + i * 0x1000;
        if (out[o + 0xff4] === id) return out.subarray(o, o + 0xf80);
      }
      throw new Error("sector");
    };
    const large = new Uint8Array(0xf80 * 4);
    for (let id = 1; id <= 4; id++) large.set(sector(id), (id - 1) * 0xf80);
    const small = sector(0);
    const [seen2, seen3] = { RS: [0x938, 0x3a8c], E: [0x988, 0x3b24], FRLG: [0x5f8, 0x3a18] }[kind];
    for (const species of [386, 201]) {
      expect([bit(small, 0x28, species), bit(small, 0x5c, species), bit(large, seen2, species), bit(large, seen3, species)]).toEqual([1, 1, 1, 1]);
    }
    expect(bit(small, 0x28, 1)).toBe(0);
    const unown = next.get({ box: 2, index: 5 })!;
    expect((small[0x1c] | (small[0x1d] << 8) | (small[0x1e] << 16) | (small[0x1f] << 24)) >>> 0).toBe(unown.pid);
    expect(next.export()).toEqual(out);
  });
});

describe("Gen 1 and 2 Pokémon files", () => {
  it("round-trips .pk1 and .pk2", async () => {
    for (const [build, size] of [[blankGen1, 69], [() => blankGen2(true), 73]] as const) {
      const s = await openSave(build(), "a.sav");
      const m = custom(s, 143, 42);
      m.nickname = "Sleepy";
      const file = s.exportMon(m)!;
      expect(file.length).toBe(size);
      expect([file[0], file[2]]).toEqual([1, 0xff]);
      expect(view(s.importMon(file))).toEqual(view(m));
      expect(s.importMon(file.subarray(0, size - 1))).toBeNull();
    }
  });
});
