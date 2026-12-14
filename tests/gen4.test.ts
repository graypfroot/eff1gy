import { beforeAll, describe, expect, it } from "vitest";
import { isGen1, isGen2 } from "../src/lib/gb";
import { isGen3 } from "../src/lib/gen3";
import { open, SaveGen4 } from "../src/lib/gen4";
import { isGen4 } from "../src/lib/gen4/detect";
import { isGen5 } from "../src/lib/gen5/detect";
import { decodeDs, packDs, type DsFormat } from "../src/lib/ds/pkm";
import { TEXT4 } from "../src/lib/ds/text";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import {
  blankSlot, BOX_SIZE, checksumPk, codes4, crc16, decryptPk, encryptPk, partyPk, plainPk, r16, r32, type PkSpec,
} from "./fixtures-ds";
import { blankGen4, LAYOUT4, PARTITION, type Kind4 } from "./fixtures-gen4";
import { blankGen5 } from "./fixtures-gen5";

const KINDS: Kind4[] = ["DP", "Pt", "HGSS"];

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

function reopen(s: SaveFile) {
  const out = s.export();
  return { out, next: open(out) as SaveGen4 };
}

function custom(s: SaveFile, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.evs = [252, 0, 4, 252, 0, 0];
  m.item = 30;
  m.friendship = 200;
  s.fixup(m);
  return m;
}

function slotBytes(file: Uint8Array, kind: Kind4, box: number, slot: number, copy = 1) {
  const L = LAYOUT4[kind];
  const at = copy * PARTITION + L.storageAt + L.boxAt(box) + slot * BOX_SIZE;
  return file.subarray(at, at + BOX_SIZE);
}

function partyBytes(file: Uint8Array, kind: Kind4, slot: number, copy = 1) {
  const L = LAYOUT4[kind];
  const at = copy * PARTITION + L.party + slot * 236;
  return file.subarray(at, at + 236);
}

const GARCHOMP: Partial<PkSpec> = {
  pid: 0x9a3c5e71, species: 445, item: 245, tid: 1111, sid: 2222, exp: 1250000, friendship: 123, ability: 8,
  markings: 0b101010, language: 3, evs: [1, 2, 3, 4, 5, 6], contest: [11, 12, 13, 14, 15, 16],
  moves: [89, 200, 337, 14], pp: [10, 5, 15, 30], ppUps: [3, 2, 1, 0], ivs: [31, 30, 29, 28, 27, 26],
  isNicknamed: true, fateful: true, gender: 1, byte41: 5, nickname: "Chompy", version: 12, otName: "Dawn",
  eggDate: [8, 12, 25], metDate: [9, 3, 14], eggLocation: 2000, eggLocationExt: 2000,
  metLocation: 3002, metLocationExt: 150, pokerus: 0x21, ball: 4, ballHgss: 20, metLevel: 1, otGender: 1, encounter: 5,
};

describe("Gen 4 text", () => {
  it("uses the game's own character codes", () => {
    const d = new Uint8Array(22);
    TEXT4.write(d, 0, 22, "Ab 1♂", 10, 0xffff);
    expect([0, 2, 4, 6, 8, 10].map((o) => r16(d, o))).toEqual([0x12b, 0x146, 0x1de, 0x122, 0x1bb, 0xffff]);
    expect(TEXT4.read(d, 0, 22)).toBe("Ab 1♂");
    TEXT4.write(d, 0, 22, "ピカ♂", 10, 0xffff);
    expect([0, 2, 4, 6].map((o) => r16(d, o))).toEqual([0x085, 0x05c, 0x0ee, 0xffff]);
    expect(TEXT4.read(d, 0, 22)).toBe("ピカ♂");
    TEXT4.write(d, 0, 22, "가", 10, 0xffff);
    expect(r16(d, 0)).toBe(0x401);
    expect(TEXT4.read(d, 0, 22)).toBe("가");
  });

  it("stops at the field's end and leaves trailing bytes alone unless told to fill", () => {
    const d = new Uint8Array(16).fill(0xaa);
    TEXT4.write(d, 0, 16, "AB", 7);
    expect(r16(d, 4)).toBe(0xffff);
    expect(d[6]).toBe(0xaa);
    TEXT4.write(d, 0, 16, "ABCDEFGHIJ", 7, 0);
    expect(TEXT4.read(d, 0, 16)).toBe("ABCDEFG");
    expect(r16(d, 14)).toBe(0xffff);
    expect(TEXT4.clean("Hé’llo☺ wörld", 10)).toBe("Hé'llo wör");
  });
});

describe("Gen 4 detection", () => {
  it.each(KINDS)("recognises %s and nothing else does", (kind) => {
    const file = blankGen4(kind);
    expect(isGen4(file)).toBe(true);
    expect((open(file) as SaveGen4).kind).toBe(kind);
    expect(isGen5(file)).toBe(false);
    expect(isGen3(file)).toBe(false);
    expect(isGen2(file)).toBe(false);
    expect(isGen1(file)).toBe(false);
  });

  it("leaves other generations' files alone", () => {
    for (const other of [blankGen1(), blankGen2(false), blankGen2(true), blankGen3("RS"), blankGen3("E"), blankGen3("FRLG"),
      blankGen5("BW"), blankGen5("B2W2"), new Uint8Array(0x80000), new Uint8Array(0x80000).fill(0xff)]) {
      expect(isGen4(other)).toBe(false);
    }
  });

  it("accepts an emulator footer and keeps it", () => {
    const footer = new TextEncoder().encode("x".repeat(106) + "|-DESMUME SAVE-|");
    const file = new Uint8Array(0x80000 + footer.length);
    file.set(blankGen4("Pt"));
    file.set(footer, 0x80000);
    expect(isGen4(file)).toBe(true);
    const s = open(file);
    expect(s.export()).toEqual(file);
    s.trainer.money = 5;
    expect(s.export().subarray(0x80000)).toEqual(footer);
  });
});

describe("Gen 4 stat formulas", () => {
  const s = open(blankGen4("Pt"));

  it("matches known values", () => {
    const garchomp = s.blank();
    s.setSpecies(garchomp, 445);
    s.setLevel(garchomp, 100);
    garchomp.ivs = [31, 31, 31, 31, 31, 31];
    garchomp.evs = [4, 252, 0, 252, 0, 0];
    s.setNature(garchomp, 3);
    expect(s.stats(garchomp)).toEqual([358, 394, 226, 303, 176, 206]);
    expect(garchomp.exp).toBe(1250000);

    const blissey = s.blank();
    s.setSpecies(blissey, 242);
    s.setLevel(blissey, 100);
    blissey.ivs = [31, 31, 31, 31, 31, 31];
    blissey.evs = [252, 0, 0, 0, 0, 0];
    expect(s.stats(blissey)[0]).toBe(714);
    expect(blissey.exp).toBe(800000);

    const shedinja = s.blank();
    s.setSpecies(shedinja, 292);
    s.setLevel(shedinja, 80);
    expect(s.stats(shedinja)[0]).toBe(1);
  });

  it("uses the form's base stats", () => {
    const deoxys = s.blank();
    s.setSpecies(deoxys, 386);
    s.setLevel(deoxys, 100);
    deoxys.ivs = [31, 31, 31, 31, 31, 31];
    deoxys.evs = [0, 0, 0, 0, 0, 0];
    s.setNature(deoxys, 0);
    expect(s.stats(deoxys)[1]).toBe(336);
    deoxys.form = 1;
    expect(s.stats(deoxys)[1]).toBe(396);
    expect(s.info(deoxys)!.n).toBe("Deoxys-Attack");
    expect(s.formOptions(deoxys).map(([, name]) => name)).toEqual(["Normal", "Attack", "Defense", "Speed"]);
    const arceus = s.blank();
    s.setSpecies(arceus, 493);
    arceus.form = 9;
    expect(s.info(arceus)!.t).toEqual(["???"]);
    expect(s.formOptions(arceus)).toHaveLength(18);
    expect(s.formOptions(s.blank())).toEqual([]);
  });
});

describe("Gen 4 Pokémon", () => {
  let s: SaveGen4;
  let F: DsFormat;
  beforeAll(() => {
    s = open(blankGen4("Pt")) as SaveGen4;
    F = { gen: 4, data: s.data, partySize: 236, text: TEXT4, forms: {} };
  });

  it("round-trips through every block order", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 96; i++) {
      const m = custom(s, 1 + (i * 37) % 493, 1 + (i % 100));
      m.nickname = "Test-" + (i % 10);
      m.pid = (((i % 32) << 13) | (m.pid & 0xfffc1fff)) >>> 0;
      s.fixup(m);
      seen.add(((m.pid >>> 13) & 31) % 24);
      const stored = packDs(F, m, false);
      expect(stored).toHaveLength(BOX_SIZE);
      const box = decodeDs(F, stored, false)!;
      expect(box.bad).toBe(false);
      expect(view(box)).toEqual(view(m));
      const party = decodeDs(F, packDs(F, m, true), true)!;
      expect(party.raw).toHaveLength(236);
      expect(view(party)).toEqual(view(m));
      expect(packDs(F, party, true)).toEqual(party.raw);
      expect(packDs(F, party, false)).toEqual(box.raw);
      const plain = decryptPk(party.raw!);
      expect(r16(plain, 6)).toBe(checksumPk(plain));
      expect(r16(plain, 8)).toBe(m.species);
      expect(plain[0x8c]).toBe(m.level);
      expect([0, 1, 2, 3, 4, 5].map((k) => r16(plain, 0x90 + k * 2))).toEqual(s.stats(m));
      expect(r16(plain, 0x8e)).toBe(s.stats(m)[0]);
    }
    expect(seen.size).toBe(24);
  });

  it("writes a new Pokémon in the documented layout", () => {
    const m = custom(s, 133, 42);
    m.nickname = "EEVEE";
    m.metLocation = 16;
    m.originGame = 10;
    m.ball = 2;
    const plain = decryptPk(packDs(F, m, false));
    const expected = plainPk(4, {
      pid: m.pid, species: 133, item: 30, tid: 12345, sid: 54321, exp: m.exp, friendship: 200, ability: m.ability,
      language: 2, evs: [252, 0, 4, 252, 0, 0], moves: [33, 45, 0, 0], pp: [56, 40, 0, 0], ppUps: [3, 0, 0, 0],
      ivs: m.ivs, gender: m.genderId, nickname: "EEVEE", version: 10, otName: "ABC",
      metDate: [m.metDate[0] - 2000, m.metDate[1], m.metDate[2]], metLocation: 16, ball: 2, metLevel: 5,
    });
    expect(plain).toEqual(expected);
  });

  it("flags corrupted data instead of decoding it", () => {
    const bytes = packDs(F, custom(s, 25, 20), false).slice();
    bytes[40] ^= 0xff;
    const m = decodeDs(F, bytes, false)!;
    expect(m.bad).toBe(true);
    expect(packDs(F, m, false)).toEqual(bytes);
    expect(packDs(F, m, true).subarray(0, BOX_SIZE)).toEqual(bytes);
    for (const patch of [(p: Uint8Array) => { p[8] = 0xff; p[9] = 0x7f; }, (p: Uint8Array) => { p[4] = 4; }]) {
      const plain = plainPk(4);
      patch(plain);
      plain[6] = checksumPk(plain) & 0xff;
      plain[7] = checksumPk(plain) >> 8;
      expect(decodeDs(F, encryptPk(plain), false)!.bad).toBe(true);
    }
    expect(decodeDs(F, blankSlot(), false)).toBeNull();
    expect(decodeDs(F, new Uint8Array(BOX_SIZE), false)).toBeNull();
    expect(decodeDs(F, new Uint8Array(BOX_SIZE).fill(0xff), false)).toBeNull();
  });

  it("keeps nature, gender, shininess and ability slot consistent", () => {
    const m = custom(s, 280, 30);
    expect(s.canSetGender(m)).toBe(true);
    expect(s.abilityOptions(m)).toEqual([[28, "Synchronize"], [36, "Trace"]]);
    for (const ability of [36, 28]) {
      s.setAbility(m, ability);
      for (let nature = 0; nature < 25; nature += 6) {
        for (const g of ["M", "F"] as const) {
          for (const shiny of [false, true]) {
            s.setNature(m, nature);
            s.setGender(m, g);
            s.setShiny(m, shiny);
            s.fixup(m);
            expect(s.nature(m)).toBe(nature);
            expect(m.pid % 25).toBe(nature);
            expect(s.gender(m)).toBe(g);
            expect((m.pid & 0xff) >= 127 ? "M" : "F").toBe(g);
            expect(m.genderId).toBe(g === "M" ? 0 : 1);
            expect(s.isShiny(m)).toBe(shiny);
            expect(m.pid & 1).toBe(ability === 36 ? 1 : 0);
            expect(s.abilityValue(m)).toBe(ability);
          }
        }
      }
    }
    const beldum = custom(s, 374, 5);
    expect(s.gender(beldum)).toBe("-");
    expect(beldum.genderId).toBe(2);
    expect(s.canSetGender(beldum)).toBe(false);
    s.setSpecies(beldum, 113);
    expect(s.gender(beldum)).toBe("F");
    expect(beldum.genderId).toBe(1);
  });

  it("follows the PID's ability slot when the species changes", () => {
    const m = custom(s, 280, 30);
    s.setAbility(m, 36);
    s.setSpecies(m, 63);
    expect(m.ability).toBe(39);
    expect(m.nickname).toBe("ABRA");
    s.setSpecies(m, 29);
    expect(m.nickname).toBe("NIDORAN♀");
  });

  it("exports and imports single Pokémon files", () => {
    const m = custom(s, 448, 60);
    s.setShiny(m, true);
    const file = s.exportMon(m)!;
    expect(file).toHaveLength(BOX_SIZE);
    expect(r16(file, 8)).toBe(448);
    expect(r16(file, 6)).toBe(checksumPk(file));
    for (const bytes of [file, encryptPk(file), partyPk(4, file, 60, 1, [1, 1, 1, 1, 1, 1])]) {
      const back = s.importMon(bytes)!;
      expect(view(back)).toEqual(view(m));
      expect(back.dirty).toBe(true);
    }
    const made = s.importMon(plainPk(4, GARCHOMP))!;
    expect(made).toMatchObject({ species: 445, nickname: "Chompy", otName: "Dawn", level: 100, ball: 20, metLocation: 150 });
    expect(s.exportMon(made)).toEqual(plainPk(4, GARCHOMP));
    expect(s.importMon(file.subarray(0, 80))).toBeNull();
    expect(s.importMon(new Uint8Array(BOX_SIZE))).toBeNull();
    expect(s.importMon(plainPk(5, { version: 21 }))).toBeNull();
    expect(s.importMon(plainPk(5, { version: 10, metLocation: 30001 }))).toBeNull();
    expect(s.importMon(partyPk(5, plainPk(5, { version: 21 }), 5, 1, [1, 1, 1, 1, 1, 1]))).toBeNull();
  });
});

describe.each(KINDS)("Gen 4 save (%s)", (kind) => {
  const file = blankGen4(kind);
  const L = LAYOUT4[kind];

  it("is recognised with valid checksums", () => {
    const s = open(file) as SaveGen4;
    expect(s).toBeInstanceOf(SaveGen4);
    expect(s.gen).toBe(4);
    expect(s.game).toBe({ DP: "Diamond / Pearl", Pt: "Platinum", HGSS: "SoulSilver" }[kind]);
    expect(s.checks).toHaveLength(2);
    expect(s.checksOk).toBe(true);
    expect(s.trainer).toEqual({ name: "ABC", tid: 12345, sid: 54321, gender: 0, money: 3000, coins: 50, hours: 12, minutes: 34, seconds: 56 });
    expect(s.party).toHaveLength(0);
    expect(s.boxes).toHaveLength(18);
    expect(s.boxes.every((b) => b.slots.length === 30 && b.slots.every((m) => m === null))).toBe(true);
    expect(s.boxes[17].name).toBe("BOX 18");
    const johto = kind === "HGSS";
    expect(s.pockets.map((p) => [p.name, p.slots.length, p.maxQty])).toEqual([
      ["Items", 165, 999], ["Key Items", 50, 1], ["TMs & HMs", johto ? 101 : 100, 99], ["Mail", 12, 999],
      ["Medicine", 40, 999], ["Berries", 64, 999], ["Balls", johto ? 24 : 15, 999], ["Battle Items", 13, 999],
    ]);
    expect(s.lists.balls).toHaveLength(johto ? 24 : 16);
    expect(s.monExt).toBe("pk4");
  });

  it("notices a damaged block", () => {
    const bad = file.slice();
    bad[PARTITION + 0x10] ^= 1;
    expect(open(bad).checks.map((c) => c.ok)).toEqual([false, true]);
    const bad2 = file.slice();
    bad2[PARTITION + L.storageAt + 0x100] ^= 1;
    expect(open(bad2).checks.map((c) => c.ok)).toEqual([true, false]);
  });

  it("exports an untouched save byte for byte", () => {
    expect(open(file).export()).toEqual(file);
  });

  it("loads the copy with the newer save counter, whichever half it is in", () => {
    for (const newest of [0, 1] as const) {
      const f = blankGen4(kind, {}, newest);
      const s = open(f);
      expect(s.trainer.money).toBe(3000);
      expect(s.export()).toEqual(f);
      s.trainer.money = 77;
      s.set({ box: 4, index: 4 }, custom(s, 25, 5));
      const out = s.export();
      const older = (1 - newest) * PARTITION;
      expect(out.subarray(older, older + PARTITION)).toEqual(f.subarray(older, older + PARTITION));
      expect(open(out).trainer.money).toBe(77);
    }
    const once = blankGen4(kind);
    once.fill(0xff, 0, PARTITION);
    expect(isGen4(once)).toBe(true);
    expect(open(once).trainer.money).toBe(3000);
    expect(open(once).export()).toEqual(once);
  });

  it("carries edits through export and reload", () => {
    const s = open(file);
    s.set({ box: PARTY, index: 0 }, custom(s, 393, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 483, 70));
    s.set({ box: 0, index: 0 }, custom(s, 151, 100));
    s.set({ box: 9, index: 17 }, custom(s, 201, 33));
    s.set({ box: 17, index: 29 }, custom(s, 493, 42));
    s.setShiny(s.get({ box: 17, index: 29 })!, true);
    s.get({ box: 9, index: 17 })!.form = 27;
    s.boxes[3].name = "STUFF";
    s.boxes[17].name = "Last one";
    s.currentBox = 5;
    Object.assign(s.trainer, { name: "DAWN", tid: 1, sid: 65535, money: 999999, coins: 1234, hours: 99, minutes: 59, seconds: 58, gender: 1 });
    s.pockets[0].slots[0] = { item: 92, qty: 5 };
    s.pockets[2].slots[0] = { item: 328, qty: 50 };
    s.pockets[4].slots[1] = { item: 17, qty: 20 };
    s.pockets[6].slots[0] = { item: 4, qty: 99 };
    s.pockets[7].slots[12] = { item: 57, qty: 3 };
    const before = state(s);
    const { out, next } = reopen(s);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 17, index: 29 })!)).toBe(true);
    expect(out.subarray(0, PARTITION)).toEqual(file.subarray(0, PARTITION));
    expect(next.export()).toEqual(out);

    const g = out.subarray(PARTITION, PARTITION + L.general);
    expect(r16(g, L.general - 2)).toBe(crc16(g.subarray(0, L.general - L.crcSkip)));
    expect([0, 2, 4, 6, 8].map((o) => r16(g, L.trainer + o))).toEqual([...codes4("DAWN"), 0xffff]);
    expect(r32(g, L.trainer + 0x14)).toBe(999999);
    expect(r16(g, L.trainer + 0x20)).toBe(1234);
    expect(g[L.party - 4]).toBe(2);
    expect([r16(g, L.bag), r16(g, L.bag + 2)]).toEqual([92, 5]);
    expect([r16(g, L.bag + L.battle), r16(g, L.bag + L.battle + 2)]).toEqual([57, 3]);
    expect(r16(g, L.bag + L.mail - 4)).toBe(0);
    const st = out.subarray(PARTITION + L.storageAt, PARTITION + L.storageAt + L.storage);
    expect(r16(st, L.storage - 2)).toBe(crc16(st.subarray(0, L.storage - L.crcSkip)));
    expect(st[L.currentBox]).toBe(5);
    expect([0, 2, 4, 6, 8, 10].map((o) => r16(st, L.boxNames + 3 * 40 + o))).toEqual([...codes4("STUFF"), 0xffff]);
    expect(r16(decryptPk(slotBytes(out, kind, 0, 0)), 8)).toBe(151);
    expect(decryptPk(slotBytes(out, kind, 9, 17))[0x40] >> 3).toBe(27);
    expect(r16(decryptPk(partyBytes(out, kind, 1)), 8)).toBe(483);
    expect(partyBytes(out, kind, 2)).toEqual(blankSlot(236));
  });

  it("never stacks an HM", () => {
    const s = open(file);
    s.pockets[2].slots[0] = { item: 420, qty: 5 };
    s.pockets[2].slots[1] = { item: 419, qty: 500 };
    expect(reopen(s).next.pockets[2].slots.slice(0, 2)).toEqual([{ item: 420, qty: 1 }, { item: 419, qty: 99 }]);
  });

  it("moves between party and boxes", () => {
    const s = open(file);
    s.set({ box: PARTY, index: 0 }, custom(s, 1, 10));
    s.set({ box: 2, index: 4 }, custom(s, 4, 20));
    const a = reopen(s).next;
    const first = a.party[0];
    a.move({ box: 2, index: 4 }, { box: PARTY, index: 1 });
    a.move({ box: PARTY, index: 0 }, { box: 2, index: 5 });
    a.move({ box: PARTY, index: 0 }, { box: 0, index: 0 });
    const { out, next: b } = reopen(a);
    expect(b.party.map((m) => m.species)).toEqual([4]);
    expect(b.get({ box: 2, index: 5 })!.species).toBe(1);
    expect(b.get({ box: 2, index: 4 })).toBeNull();
    expect(b.checksOk).toBe(true);
    const plain = decryptPk(b.party[0].raw!);
    expect(plain[0x8c]).toBe(20);
    expect([0, 1, 2, 3, 4, 5].map((k) => r16(plain, 0x90 + k * 2))).toEqual(b.stats(b.party[0]));
    expect(r16(plain, 0x8e)).toBe(b.stats(b.party[0])[0]);
    expect(slotBytes(out, kind, 2, 4)).toEqual(blankSlot());
    expect(slotBytes(out, kind, 2, 5)).toEqual(first.raw!.subarray(0, BOX_SIZE));
  });

  it("marks changed boxes for the next in-game save (HeartGold/SoulSilver only)", () => {
    const flags = (out: Uint8Array) => r32(out, PARTITION + L.storageAt + 0x12004);
    const s = open(file);
    s.trainer.money = 1;
    s.boxes[1].name = "X";
    if (kind === "HGSS") expect(flags(s.export())).toBe(0);
    s.set({ box: 6, index: 6 }, custom(s, 25, 5));
    if (kind === "HGSS") expect(flags(s.export())).toBe(0x3ffff);
    else expect(reopen(s).next.get({ box: 6, index: 6 })!.species).toBe(25);
  });
});

describe("Gen 4 save with Pokémon already in it", () => {
  const specs = Array.from({ length: 32 }, (_, k): Partial<PkSpec> => ({
    ...GARCHOMP, pid: ((k << 13) | (0x9a3c5e71 & 0xfffc1fff)) >>> 0, species: 387 + k, nickname: `Mon${k}`, exp: 1000 + k,
  }));
  const pikachu: Partial<PkSpec> = { pid: 0x00000051, ivs: [31, 31, 31, 31, 31, 31], exp: 8000, metLocation: 16, ball: 2 };
  const corrupt = encryptPk(plainPk(4, { species: 150 }));
  corrupt[77] ^= 0x10;
  const placed = {
    party: [encryptPk(partyPk(4, plainPk(4, pikachu), 20, 17, [55, 31, 21, 51, 27, 25], 8))],
    boxes: [
      ...specs.map((spec, k): [number, number, Uint8Array] => [k % 18, k % 30, encryptPk(plainPk(4, spec))]),
      [5, 29, corrupt] as [number, number, Uint8Array],
    ],
  };
  const file = blankGen4("HGSS", placed);
  const at = (k: number) => ({ box: k % 18, index: k % 30 });
  const format = (s: SaveFile): DsFormat => ({ gen: 4, data: s.data, partySize: 236, text: TEXT4, forms: {} });

  it("reads every field from its documented place", () => {
    const s = open(file);
    expect(s.checksOk).toBe(true);
    specs.forEach((spec, k) => {
      const m = s.get(at(k))!;
      expect(m.bad).toBe(false);
      expect(view(m)).toEqual({
        species: 387 + k, form: 0, nickname: `Mon${k}`, isNicknamed: true, otName: "Dawn", tid: 1111, sid: 2222, otGender: 1,
        exp: 1000 + k, level: m.level, item: 245, moves: [89, 200, 337, 14], pp: [10, 5, 15, 30], ppUps: [3, 2, 1, 0],
        relearn: [0, 0, 0, 0], ivs: [31, 30, 29, 28, 27, 26], evs: [1, 2, 3, 4, 5, 6], friendship: 123, pokerus: 0x21,
        isEgg: false, fateful: true, pid: spec.pid, ec: 0, nature: spec.pid! % 25, statNature: 0, genderId: 1, ability: 8,
        abilityNum: 0, ball: 20, metLocation: 150, eggLocation: 2000, metLevel: 1, metDate: [2009, 3, 14],
        eggDate: [2008, 12, 25], originGame: 12, language: 3, markings: 0b101010, status: 0, ribbons: [],
        x: { cool: 11, beauty: 12, cute: 13, smart: 14, tough: 15, sheen: 16, shinyLeaf: 5, encounter: 5 }, xs: {}, bad: false,
      });
    });
    const p = s.party[0];
    expect(p).toMatchObject({ species: 25, level: 20, status: 8, hp: 17, nickname: "PIKACHU", metLocation: 16, ball: 2 });
    expect(s.stats(p)).toEqual([50, 33, 23, 47, 31, 27]);
    expect(s.export()).toEqual(file);
  });

  it("re-encodes an edited Pokémon without disturbing the rest of it", () => {
    const s = open(file);
    specs.forEach((_, k) => {
      const m = s.get(at(k))!;
      m.item = 99;
      m.exp = 5000 + k;
      m.ivs[2] = 7;
      m.x.sheen = 200;
      m.dirty = true;
    });
    const out = s.export();
    specs.forEach((spec, k) => {
      const expected = plainPk(4, { ...spec, item: 99, exp: 5000 + k, ivs: [31, 30, 7, 28, 27, 26], contest: [11, 12, 13, 14, 15, 200] });
      expect(decryptPk(slotBytes(out, "HGSS", k % 18, k % 30))).toEqual(expected);
    });
    expect(open(out).checksOk).toBe(true);
  });

  it("stores Platinum and Johto locations and balls where the older games expect them", () => {
    const s = open(file);
    const m = s.get({ box: 0, index: 0 })!;
    const edit = (change: Partial<Mon>) => {
      Object.assign(m, change, { dirty: true });
      const p = decryptPk(packDs(format(s), m, false));
      return { met: [r16(p, 0x80), r16(p, 0x46)], egg: [r16(p, 0x7e), r16(p, 0x44)], ball: [p[0x83], p[0x86]] };
    };
    expect(edit({})).toEqual({ met: [3002, 150], egg: [2000, 2000], ball: [4, 20] });
    expect(edit({ metLocation: 16 }).met).toEqual([16, 16]);
    expect(edit({ metLocation: 230 }).met).toEqual([3002, 230]);
    expect(edit({ metLocation: 0, eggLocation: 0 })).toMatchObject({ met: [0, 0], egg: [0, 0] });
    expect(edit({ ball: 3 }).ball).toEqual([3, 3]);
    expect(edit({ ball: 24 }).ball).toEqual([4, 24]);
    const old = s.party[0];
    old.metLocation = 50;
    old.ball = 5;
    old.dirty = true;
    const p = decryptPk(packDs(format(s), old, false));
    expect([r16(p, 0x80), r16(p, 0x46), p[0x83], p[0x86]]).toEqual([50, 0, 5, 0]);
  });

  it("keeps a corrupted Pokémon byte for byte, wherever it goes", () => {
    const s = open(file);
    const bad = s.get({ box: 5, index: 29 })!;
    expect(bad.bad).toBe(true);
    s.move({ box: 5, index: 29 }, { box: 12, index: 3 });
    const out = s.export();
    expect(slotBytes(out, "HGSS", 12, 3)).toEqual(corrupt);
    expect(slotBytes(out, "HGSS", 5, 29)).toEqual(blankSlot());
    const again = open(out);
    expect(again.get({ box: 12, index: 3 })!.bad).toBe(true);
    expect(again.checksOk).toBe(true);
  });

  it("keeps held mail and other party-only bytes when a party Pokémon is edited", () => {
    const withMail = partyPk(4, plainPk(4, pikachu), 20, 17, [55, 31, 21, 51, 27, 25]);
    withMail.fill(0x5a, 0x9c, 0xec);
    withMail[0x8d] = 3;
    const s = open(blankGen4("DP", { party: [encryptPk(withMail)] }));
    s.setLevel(s.party[0], 50);
    const plain = decryptPk(partyBytes(s.export(), "DP", 0));
    expect(plain.subarray(0x9c, 0xec)).toEqual(withMail.subarray(0x9c, 0xec));
    expect(plain[0x8d]).toBe(3);
    expect(plain[0x8c]).toBe(50);
    expect(r16(plain, 0x8e)).toBe(17);
    expect([0, 1, 2, 3, 4, 5].map((k) => r16(plain, 0x90 + k * 2))).toEqual(s.stats(s.party[0]));
    expect(r32(plain, 0x10)).toBe(125000);
  });
});

describe("Gen 4 stored gender", () => {
  const shedinja = encryptPk(plainPk(4, { species: 292, gender: 0, nickname: "SHEDINJA", pid: 0x00000051 }));
  const file = blankGen4("DP", { boxes: [[0, 0, shedinja]] });

  it("is left as loaded until the PID or species changes", () => {
    const s = open(file);
    const m = s.get({ box: 0, index: 0 })!;
    expect(s.gender(m)).toBe("-");
    m.item = 5;
    m.dirty = true;
    s.fixup(m);
    expect(m.genderId).toBe(0);
    expect(decryptPk(slotBytes(s.export(), "DP", 0, 0))[0x40]).toBe(0);
    s.setSpecies(m, 291);
    expect(m.genderId).toBe(1);
    s.setSpecies(m, 292);
    expect(m.genderId).toBe(2);
  });

  it("follows a PID typed in by hand", () => {
    const s = open(file);
    const m = custom(s, 280, 10);
    m.pid = 0x00000010;
    s.fixup(m);
    expect([m.genderId, m.nature, s.gender(m)]).toEqual([1, 16, "F"]);
    m.pid = 0x000000f3;
    s.fixup(m);
    expect([m.genderId, m.nature, s.gender(m)]).toEqual([0, 243 % 25, "M"]);
  });
});
