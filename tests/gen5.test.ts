import { beforeAll, describe, expect, it } from "vitest";
import { isGen1, isGen2 } from "../src/lib/gb";
import { isGen3 } from "../src/lib/gen3";
import { isGen4 } from "../src/lib/gen4/detect";
import { open, SaveGen5 } from "../src/lib/gen5";
import { isGen5 } from "../src/lib/gen5/detect";
import { decodeDs, packDs, type DsFormat } from "../src/lib/ds/pkm";
import { TEXT5 } from "../src/lib/ds/text";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import {
  blankSlot, BOX_SIZE, checksumPk, codes5, decryptPk, encryptPk, partyPk, plainPk, r16, r32, type PkSpec,
} from "./fixtures-ds";
import { blankGen4 } from "./fixtures-gen4";
import { blankGen5, BLOCKS5, LAYOUT5, sign5, type Kind5 } from "./fixtures-gen5";

const KINDS: Kind5[] = ["BW", "B2W2"];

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
  return { out, next: open(out) as SaveGen5 };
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

const slotBytes = (file: Uint8Array, box: number, slot: number) =>
  file.subarray(0x400 + box * 0x1000 + slot * BOX_SIZE, 0x400 + box * 0x1000 + (slot + 1) * BOX_SIZE);
const partyBytes = (file: Uint8Array, slot: number) => file.subarray(0x18e08 + slot * 220, 0x18e08 + (slot + 1) * 220);
const format = (s: SaveFile): DsFormat => ({ gen: 5, data: s.data, partySize: 220, text: TEXT5, forms: {} });

const GARCHOMP: Partial<PkSpec> = {
  pid: 0x9a3c5e71, species: 445, item: 245, tid: 1111, sid: 2222, exp: 1250000, friendship: 123, ability: 24,
  markings: 0b101010, language: 3, evs: [1, 2, 3, 4, 5, 6], contest: [11, 12, 13, 14, 15, 16],
  moves: [89, 200, 337, 14], pp: [10, 5, 15, 30], ppUps: [3, 2, 1, 0], ivs: [31, 30, 29, 28, 27, 26],
  isNicknamed: true, fateful: true, gender: 1, byte41: 13, byte42: 3, nickname: "Chompy", version: 21, otName: "Hilda",
  eggDate: [10, 12, 25], metDate: [11, 3, 14], eggLocation: 60002, metLocation: 30001, pokerus: 0x21, ball: 25,
  metLevel: 1, otGender: 1, encounter: 5, byte87: 200,
};

describe("Gen 5 text", () => {
  it("stores UTF-16 with its own half-width gender symbols", () => {
    const d = new Uint8Array(22);
    TEXT5.write(d, 0, 22, "Ab 1♂", 10, 0);
    expect([0, 2, 4, 6, 8, 10, 12].map((o) => r16(d, o))).toEqual([0x41, 0x62, 0x20, 0x31, 0x246d, 0xffff, 0]);
    expect(TEXT5.read(d, 0, 22)).toBe("Ab 1♂");
    TEXT5.write(d, 0, 22, "ピカ♀", 10, 0);
    expect([0, 2, 4, 6].map((o) => r16(d, o))).toEqual([0x30d4, 0x30ab, 0x2640, 0xffff]);
    expect(TEXT5.read(d, 0, 22)).toBe("ピカ♀");
    TEXT5.write(d, 0, 16, "ABCDEFGHIJ", 7);
    expect(TEXT5.read(d, 0, 16)).toBe("ABCDEFG");
    expect(TEXT5.clean("Hé’llo☺ wörld", 10)).toBe("Hé'llo wör");
  });
});

describe("Gen 5 detection", () => {
  it.each(KINDS)("recognises %s and nothing else does", (kind) => {
    const file = blankGen5(kind);
    expect(isGen5(file)).toBe(true);
    expect((open(file) as SaveGen5).kind).toBe(kind);
    expect(isGen4(file)).toBe(false);
    expect(isGen3(file)).toBe(false);
    expect(isGen2(file)).toBe(false);
    expect(isGen1(file)).toBe(false);
  });

  it("leaves other generations' files alone", () => {
    for (const other of [blankGen1(), blankGen2(false), blankGen2(true), blankGen3("RS"), blankGen3("E"), blankGen3("FRLG"),
      blankGen4("DP"), blankGen4("Pt"), blankGen4("HGSS"), new Uint8Array(0x80000), new Uint8Array(0x80000).fill(0xff)]) {
      expect(isGen5(other)).toBe(false);
    }
  });

  it("accepts an emulator footer and keeps it", () => {
    const footer = new TextEncoder().encode("x".repeat(106) + "|-DESMUME SAVE-|");
    const file = new Uint8Array(0x80000 + footer.length);
    file.set(blankGen5("B2W2"));
    file.set(footer, 0x80000);
    expect(isGen5(file)).toBe(true);
    const s = open(file);
    expect(s.export()).toEqual(file);
    s.trainer.money = 5;
    expect(s.export().subarray(0x80000)).toEqual(footer);
  });
});

describe("Gen 5 stat formulas", () => {
  const s = open(blankGen5("B2W2"));

  it("matches known values", () => {
    const haxorus = s.blank();
    s.setSpecies(haxorus, 612);
    s.setLevel(haxorus, 100);
    haxorus.ivs = [31, 31, 31, 31, 31, 31];
    haxorus.evs = [4, 252, 0, 252, 0, 0];
    const pid = haxorus.pid;
    s.setNature(haxorus, 3);
    expect(haxorus.pid).toBe(pid);
    expect(s.nature(haxorus)).toBe(3);
    expect(s.stats(haxorus)).toEqual([294, 432, 216, 293, 140, 176]);
    expect(haxorus.exp).toBe(1250000);

    const blissey = s.blank();
    s.setSpecies(blissey, 242);
    s.setLevel(blissey, 100);
    blissey.ivs = [31, 31, 31, 31, 31, 31];
    blissey.evs = [252, 0, 0, 0, 0, 0];
    expect(s.stats(blissey)[0]).toBe(714);

    const shedinja = s.blank();
    s.setSpecies(shedinja, 292);
    s.setLevel(shedinja, 80);
    expect(s.stats(shedinja)[0]).toBe(1);
  });

  it("uses the form's base stats", () => {
    const kyurem = s.blank();
    s.setSpecies(kyurem, 646);
    s.setLevel(kyurem, 100);
    kyurem.ivs = [31, 31, 31, 31, 31, 31];
    kyurem.evs = [0, 0, 0, 0, 0, 0];
    s.setNature(kyurem, 0);
    expect(s.stats(kyurem)[1]).toBe(296);
    kyurem.form = 2;
    expect(s.stats(kyurem)[1]).toBe(376);
    expect(s.info(kyurem)!.n).toBe("Kyurem-Black");
    expect(s.formOptions(kyurem).map(([, name]) => name)).toEqual(["Normal", "White", "Black"]);
    const arceus = s.blank();
    s.setSpecies(arceus, 493);
    expect(s.formOptions(arceus)).toHaveLength(17);
    arceus.form = 9;
    expect(s.info(arceus)!.t).toEqual(["Fire"]);
    expect(s.formOptions(s.blank())).toEqual([]);
  });
});

describe("Gen 5 Pokémon", () => {
  let s: SaveGen5;
  let F: DsFormat;
  beforeAll(() => {
    s = open(blankGen5("BW")) as SaveGen5;
    F = format(s);
  });

  it("round-trips through every block order", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 96; i++) {
      const m = custom(s, 1 + (i * 37) % 649, 1 + (i % 100));
      m.nickname = "Test-" + (i % 10);
      m.pid = (((i % 32) << 13) | (m.pid & 0xfffc1fff)) >>> 0;
      m.nature = i % 25;
      s.fixup(m);
      seen.add(((m.pid >>> 13) & 31) % 24);
      const stored = packDs(F, m, false);
      expect(stored).toHaveLength(BOX_SIZE);
      const box = decodeDs(F, stored, false)!;
      expect(box.bad).toBe(false);
      expect(view(box)).toEqual(view(m));
      const party = decodeDs(F, packDs(F, m, true), true)!;
      expect(party.raw).toHaveLength(220);
      expect(view(party)).toEqual(view(m));
      expect(packDs(F, party, true)).toEqual(party.raw);
      expect(packDs(F, party, false)).toEqual(box.raw);
      const plain = decryptPk(party.raw!);
      expect(r16(plain, 6)).toBe(checksumPk(plain));
      expect(r16(plain, 8)).toBe(m.species);
      expect(plain[0x41]).toBe(i % 25);
      expect(plain[0x8c]).toBe(m.level);
      expect([0, 1, 2, 3, 4, 5].map((k) => r16(plain, 0x90 + k * 2))).toEqual(s.stats(m));
      expect(r16(plain, 0x8e)).toBe(s.stats(m)[0]);
    }
    expect(seen.size).toBe(24);
  });

  it("writes a new Pokémon in the documented layout", () => {
    const m = custom(s, 133, 42);
    expect(m.nickname).toBe("Eevee");
    m.metLocation = 16;
    m.ball = 2;
    m.nature = 7;
    const plain = decryptPk(packDs(F, m, false));
    const expected = plainPk(5, {
      pid: m.pid, species: 133, item: 30, tid: 12345, sid: 54321, exp: m.exp, friendship: 200, ability: m.ability,
      language: 2, evs: [252, 0, 4, 252, 0, 0], moves: [33, 45, 0, 0], pp: [56, 40, 0, 0], ppUps: [3, 0, 0, 0],
      ivs: m.ivs, gender: m.genderId, byte41: 7, nickname: "Eevee", version: 20, otName: "ABC",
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
      const plain = plainPk(5);
      patch(plain);
      plain[6] = checksumPk(plain) & 0xff;
      plain[7] = checksumPk(plain) >> 8;
      expect(decodeDs(F, encryptPk(plain), false)!.bad).toBe(true);
    }
    expect(decodeDs(F, blankSlot(), false)).toBeNull();
    expect(decodeDs(F, new Uint8Array(BOX_SIZE), false)).toBeNull();
    expect(decodeDs(F, new Uint8Array(BOX_SIZE).fill(0xff), false)).toBeNull();
  });

  it("keeps gender, shininess and ability slot consistent, and the nature apart", () => {
    const m = custom(s, 280, 30);
    expect(s.abilityOptions(m)).toEqual([[28, "Synchronize"], [36, "Trace"], [140, "Telepathy (Hidden)"]]);
    for (const ability of [36, 28]) {
      s.setAbility(m, ability);
      s.setNature(m, 11);
      for (const g of ["M", "F"] as const) {
        for (const shiny of [false, true]) {
          s.setGender(m, g);
          s.setShiny(m, shiny);
          s.fixup(m);
          expect(s.nature(m)).toBe(11);
          expect(s.gender(m)).toBe(g);
          expect((m.pid & 0xff) >= 127 ? "M" : "F").toBe(g);
          expect(m.genderId).toBe(g === "M" ? 0 : 1);
          expect(s.isShiny(m)).toBe(shiny);
          expect((m.pid >>> 16) & 1).toBe(ability === 36 ? 1 : 0);
          expect(s.abilityValue(m)).toBe(ability);
          expect(m.x.hiddenAbility).toBe(0);
        }
      }
    }
    m.originGame = 10;
    s.setAbility(m, m.pid & 1 ? 28 : 36);
    expect(m.pid & 1).toBe(m.ability === 36 ? 1 : 0);
  });

  it("tracks the hidden ability flag", () => {
    const m = custom(s, 1, 10);
    expect(s.abilityOptions(m)).toEqual([[65, "Overgrow"], [34, "Chlorophyll (Hidden)"]]);
    const pid = m.pid;
    s.setAbility(m, 34);
    expect(m).toMatchObject({ ability: 34, pid, x: { hiddenAbility: 1 } });
    s.setSpecies(m, 495);
    expect(m).toMatchObject({ ability: 126, x: { hiddenAbility: 1 } });
    s.setAbility(m, 65);
    expect(m).toMatchObject({ ability: 65, x: { hiddenAbility: 0 } });
    const back = decodeDs(F, packDs(F, m, false), false)!;
    expect(back.x.hiddenAbility).toBe(0);
    s.setAbility(m, 126);
    expect(decryptPk(packDs(F, m, false))[0x42] & 1).toBe(1);
  });

  it("exports and imports single Pokémon files", () => {
    const m = custom(s, 448, 60);
    s.setShiny(m, true);
    const file = s.exportMon(m)!;
    expect(file).toHaveLength(BOX_SIZE);
    expect(r16(file, 8)).toBe(448);
    expect(r16(file, 6)).toBe(checksumPk(file));
    for (const bytes of [file, encryptPk(file), partyPk(5, file, 60, 1, [1, 1, 1, 1, 1, 1])]) {
      const back = s.importMon(bytes)!;
      expect(view(back)).toEqual(view(m));
      expect(back.dirty).toBe(true);
    }
    const made = s.importMon(plainPk(5, GARCHOMP))!;
    expect(made).toMatchObject({ species: 445, nickname: "Chompy", otName: "Hilda", level: 100, ball: 25, nature: 13 });
    expect(s.exportMon(made)).toEqual(plainPk(5, GARCHOMP));
    expect(s.importMon(file.subarray(0, 80))).toBeNull();
    expect(s.importMon(new Uint8Array(BOX_SIZE))).toBeNull();
    expect(s.importMon(plainPk(4, { version: 10, metLocation: 16 }))).toBeNull();
    expect(s.importMon(partyPk(4, plainPk(4, { version: 21 }), 5, 1, [1, 1, 1, 1, 1, 1]))).toBeNull();
    expect(s.importMon(plainPk(5, { version: 10, metLocation: 30001 }))!.species).toBe(25);
  });
});

describe.each(KINDS)("Gen 5 save (%s)", (kind) => {
  const file = blankGen5(kind);
  const L = LAYOUT5[kind];

  it("is recognised with valid checksums", () => {
    const s = open(file) as SaveGen5;
    expect(s).toBeInstanceOf(SaveGen5);
    expect(s.gen).toBe(5);
    expect(s.game).toBe({ BW: "White", B2W2: "Black 2" }[kind]);
    expect(s.checks).toHaveLength(BLOCKS5[kind].length);
    expect(s.checksOk).toBe(true);
    expect(s.trainer).toEqual({ name: "ABC", tid: 12345, sid: 54321, gender: 0, money: 3000, coins: 0, hours: 12, minutes: 34, seconds: 56 });
    expect(s.has("coins")).toBe(false);
    expect(s.party).toHaveLength(0);
    expect(s.boxes).toHaveLength(24);
    expect(s.boxes.every((b) => b.slots.length === 30 && b.slots.every((m) => m === null))).toBe(true);
    expect(s.boxes[23].name).toBe("Box 24");
    expect(s.pockets.map((p) => [p.name, p.slots.length, p.maxQty])).toEqual([
      ["Items", 310, 999], ["Key Items", 83, 1], ["TMs & HMs", 109, 1], ["Medicine", 48, 999], ["Berries", 64, 999],
    ]);
    expect(s.lists.balls).toHaveLength(25);
    expect(s.lists.locations.length).toBeGreaterThan(150);
    expect(s.monExt).toBe("pk5");
    const fresh = s.blank();
    if (fresh.originGame !== L.version) expect(fresh.metLocation).toBe(30001);
  });

  it("notices a damaged block, in the block or in the table", () => {
    const bad = file.slice();
    bad[0x3400 + 77] ^= 1;
    expect(open(bad).checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["Box 4"]);
    const [party, partyLength] = BLOCKS5[kind][26];
    const bad2 = file.slice();
    bad2[party + partyLength + 2] ^= 1;
    expect(open(bad2).checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["Party"]);
    const table = BLOCKS5[kind][BLOCKS5[kind].length - 1][0];
    const bad3 = file.slice();
    bad3[table + 26 * 2] ^= 1;
    expect(isGen5(bad3)).toBe(false);
  });

  it("exports an untouched save byte for byte", () => {
    expect(open(file).export()).toEqual(file);
  });

  it("carries edits through export and reload", () => {
    const s = open(file);
    s.set({ box: PARTY, index: 0 }, custom(s, 495, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 643, 70));
    s.set({ box: 0, index: 0 }, custom(s, 151, 100));
    s.set({ box: 9, index: 17 }, custom(s, 585, 33));
    s.set({ box: 23, index: 29 }, custom(s, 649, 42));
    s.setShiny(s.get({ box: 23, index: 29 })!, true);
    s.get({ box: 9, index: 17 })!.form = 3;
    s.boxes[3].name = "Stuff";
    s.boxes[23].name = "Last one";
    s.currentBox = 5;
    Object.assign(s.trainer, { name: "Hilda", tid: 1, sid: 65535, money: 9999999, hours: 99, minutes: 59, seconds: 58, gender: 1 });
    s.pockets[0].slots[0] = { item: 92, qty: 5 };
    s.pockets[1].slots[0] = { item: 447, qty: 1 };
    s.pockets[2].slots[0] = { item: 328, qty: 1 };
    s.pockets[3].slots[1] = { item: 17, qty: 20 };
    s.pockets[4].slots[63] = { item: 149, qty: 999 };
    const before = state(s);
    const { out, next } = reopen(s);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 23, index: 29 })!)).toBe(true);
    expect(out.subarray(L.end)).toEqual(file.subarray(L.end));
    expect(next.export()).toEqual(out);
    const resigned = out.slice();
    sign5(resigned, kind);
    expect(resigned).toEqual(out);

    expect([0, 2, 4, 6, 8, 10].map((o) => r16(out, L.trainer + 4 + o))).toEqual([...codes5("Hilda"), 0xffff]);
    expect(r16(out, L.trainer + 0x16)).toBe(65535);
    expect(out[L.trainer + 0x21]).toBe(1);
    expect(r32(out, L.money)).toBe(9999999);
    expect(out[L.party + 4]).toBe(2);
    expect([r16(out, L.bag), r16(out, L.bag + 2)]).toEqual([92, 5]);
    expect([r16(out, L.bag + 0x4d8), r16(out, L.bag + 0x4da)]).toEqual([447, 1]);
    expect([r16(out, L.bag + 0x898), r16(out, L.bag + 0x89a)]).toEqual([149, 999]);
    expect(out[0]).toBe(5);
    expect([0, 2, 4, 6, 8, 10].map((o) => r16(out, L.boxNames + 3 * 0x28 + o))).toEqual([...codes5("Stuff"), 0xffff]);
    expect(r16(decryptPk(slotBytes(out, 0, 0)), 8)).toBe(151);
    expect(decryptPk(slotBytes(out, 9, 17))[0x40] >> 3).toBe(3);
    expect(r16(decryptPk(partyBytes(out, 1)), 8)).toBe(643);
    expect(partyBytes(out, 2)).toEqual(blankSlot(220));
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
    expect(slotBytes(out, 2, 4)).toEqual(blankSlot());
    expect(slotBytes(out, 2, 5)).toEqual(first.raw!.subarray(0, BOX_SIZE));
  });
});

describe("Gen 5 save with Pokémon already in it", () => {
  const specs = Array.from({ length: 32 }, (_, k): Partial<PkSpec> => ({
    ...GARCHOMP, pid: ((k << 13) | (0x9a3c5e71 & 0xfffc1fff)) >>> 0, species: 494 + k, nickname: `Mon${k}`, exp: 1000 + k,
  }));
  const at = (k: number) => ({ box: k % 24, index: k % 30 });
  const pikachu: Partial<PkSpec> = { pid: 0x00000051, ivs: [31, 31, 31, 31, 31, 31], exp: 8000, byte41: 3, version: 20, metLocation: 16, ball: 2 };
  const corrupt = encryptPk(plainPk(5, { species: 150 }));
  corrupt[77] ^= 0x10;
  const placed = {
    party: [encryptPk(partyPk(5, plainPk(5, pikachu), 20, 17, [55, 31, 21, 51, 27, 25], 8))],
    boxes: [
      ...specs.map((spec, k): [number, number, Uint8Array] => [k % 24, k % 30, encryptPk(plainPk(5, spec))]),
      [7, 3, corrupt] as [number, number, Uint8Array],
    ],
  };
  const file = blankGen5("B2W2", placed);

  it("reads every field from its documented place", () => {
    const s = open(file);
    expect(s.checksOk).toBe(true);
    specs.forEach((spec, k) => {
      const m = s.get(at(k))!;
      expect(view(m)).toEqual({
        species: 494 + k, form: 0, nickname: `Mon${k}`, isNicknamed: true, otName: "Hilda", tid: 1111, sid: 2222, otGender: 1,
        exp: 1000 + k, level: m.level, item: 245, moves: [89, 200, 337, 14], pp: [10, 5, 15, 30], ppUps: [3, 2, 1, 0],
        relearn: [0, 0, 0, 0], ivs: [31, 30, 29, 28, 27, 26], evs: [1, 2, 3, 4, 5, 6], friendship: 123, pokerus: 0x21,
        isEgg: false, fateful: true, pid: spec.pid, ec: 0, nature: 13, statNature: 0, genderId: 1, ability: 24,
        abilityNum: 0, ball: 25, metLocation: 30001, eggLocation: 60002, metLevel: 1, metDate: [2011, 3, 14],
        eggDate: [2010, 12, 25], originGame: 21, language: 3, markings: 0b101010, status: 0, ribbons: [],
        x: { cool: 11, beauty: 12, cute: 13, smart: 14, tough: 15, sheen: 16, hiddenAbility: 1, nSparkle: 1, pokestarFame: 200, encounter: 5 },
        xs: {}, bad: false,
      });
    });
    const p = s.party[0];
    expect(p).toMatchObject({ species: 25, level: 20, status: 8, hp: 17, nickname: "PIKACHU", nature: 3 });
    expect(s.stats(p)).toEqual([50, 36, 23, 47, 27, 27]);
    expect(s.export()).toEqual(file);
  });

  it("re-encodes an edited Pokémon without disturbing the rest of it", () => {
    const s = open(file);
    specs.forEach((_, k) => {
      const m = s.get(at(k))!;
      m.item = 99;
      m.exp = 5000 + k;
      m.ivs[2] = 7;
      m.nature = 20;
      m.x.nSparkle = 0;
      m.dirty = true;
    });
    const out = s.export();
    specs.forEach((spec, k) => {
      const expected = plainPk(5, { ...spec, item: 99, exp: 5000 + k, ivs: [31, 30, 7, 28, 27, 26], byte41: 20, byte42: 1 });
      expect(decryptPk(slotBytes(out, k % 24, k % 30))).toEqual(expected);
    });
    expect(open(out).checksOk).toBe(true);
  });

  it("keeps a corrupted Pokémon byte for byte, wherever it goes", () => {
    const s = open(file);
    expect(s.get({ box: 7, index: 3 })!.bad).toBe(true);
    s.move({ box: 7, index: 3 }, { box: 12, index: 3 });
    const out = s.export();
    expect(slotBytes(out, 12, 3)).toEqual(corrupt);
    expect(slotBytes(out, 7, 3)).toEqual(blankSlot());
    const again = open(out);
    expect(again.get({ box: 12, index: 3 })!.bad).toBe(true);
    expect(again.checksOk).toBe(true);
  });

  it("keeps held mail when a party Pokémon is edited", () => {
    const withMail = partyPk(5, plainPk(5, pikachu), 20, 17, [55, 31, 21, 51, 27, 25]);
    withMail.fill(0x5a, 0x9c, 0xdc);
    const s = open(blankGen5("BW", { party: [encryptPk(withMail)] }));
    s.setLevel(s.party[0], 50);
    const plain = decryptPk(partyBytes(s.export(), 0));
    expect(plain.subarray(0x9c, 0xdc)).toEqual(withMail.subarray(0x9c, 0xdc));
    expect(plain[0x8c]).toBe(50);
    expect(r16(plain, 0x8e)).toBe(17);
    expect([0, 1, 2, 3, 4, 5].map((k) => r16(plain, 0x90 + k * 2))).toEqual(s.stats(s.party[0]));
    expect(r32(plain, 0x10)).toBe(125000);
  });
});
