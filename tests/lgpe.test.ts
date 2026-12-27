import { describe, expect, it } from "vitest";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { isBDSP } from "../src/lib/bdsp/detect";
import { isLGPE } from "../src/lib/lgpe/detect";
import { crc16, open, SaveLGPE } from "../src/lib/lgpe";
import { cp7b, decode7b, decrypt7b, pack7b, size7b, stats7b } from "../src/lib/lgpe/pb7";
import { blankGen3 } from "./fixtures";
import { blankBDSP } from "./fixtures-bdsp";
import { blankLGPE, encryptPB7, LGPE, plainPB7, sealLGPE, w16 } from "./fixtures-lgpe";
import { History } from "../src/lib/history";
import { makePluginApi } from "../src/pluginApi";

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const slot = (d: Uint8Array, i: number) => d.slice(LGPE.storage + i * LGPE.slot, LGPE.storage + (i + 1) * LGPE.slot);
const pointers = (d: Uint8Array) => Array.from({ length: 8 }, (_, i) => u16(d, LGPE.pointers + i * 2));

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

const load = (file: Uint8Array) => open(file) as SaveLGPE;

function custom(s: SaveFile, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.relearn = [33, 45, 0, 0];
  m.evs = [1, 2, 3, 4, 5, 6];
  m.friendship = 200;
  m.x.avHp = 7; m.x.avAtk = 200; m.x.avSpD = 31;
  m.x.htDef = 1; m.x.htSpe = 1;
  m.x.height = 255; m.x.weight = 1;
  m.x.favorite = 1;
  m.markings = 0x0a51;
  m.metLocation = 28;
  m.metLevel = level;
  m.ball = 12;
  m.fateful = true;
  s.fixup(m);
  return m;
}

const PIKACHU = plainPB7({ ec: 0x00000000, species: 25, form: 8, exp: 1000, nickname: "Sparky", avs: [1, 2, 3, 4, 5, 6], height: 100, weight: 200 });
const MEWTWO = plainPB7({ ec: 0x9e3779b9, species: 150, exp: 1250000, nature: 15, gender: 2, friendship: 255, nickname: "Mewtwo" });
const RAICHU = plainPB7({ ec: 0xcafebabe, species: 26, form: 1, exp: 8000, gender: 1 });
const three = () => blankLGPE(false, [PIKACHU, MEWTWO, RAICHU].map(encryptPB7), [0, 2], 0);

describe("Let's Go detection", () => {
  it("recognises the save and nothing else", () => {
    expect(isLGPE(blankLGPE())).toBe(true);
    expect(isLGPE(blankLGPE(true))).toBe(true);
    expect(isLGPE(new Uint8Array(0x100000))).toBe(false);
    expect(isLGPE(blankLGPE().slice(0, 0xb8800))).toBe(false);
    expect(isLGPE(blankGen3("E"))).toBe(false);
    expect(isLGPE(blankBDSP(0x34))).toBe(false);
    expect(isBDSP(blankLGPE())).toBe(false);
    const noTable = blankLGPE();
    noTable[LGPE.blockInfo + 0x14 + 19 * 8 + 4] = 0;
    expect(isLGPE(noTable)).toBe(false);
  });

  it("uses the block checksum the format documents", () => {
    expect(crc16(new TextEncoder().encode("123456789"))).toBe(0xbb3d);
  });
});

describe("Let's Go save", () => {
  it("shares one limit of 1000 between the boxes and the party, and turns the 1001st away", () => {
    const s = load(blankLGPE());
    const make = () => {
      const m = s.blank();
      s.setSpecies(m, 4);
      s.setLevel(m, 12);
      m.dirty = true;
      s.fixup(m);
      return m;
    };
    s.party = [make()];
    let left = 998;
    for (const b of s.boxes) for (let i = 0; i < b.slots.length && left > 0; i++, left--) b.slots[i] = make();
    const last = { box: s.boxes.length - 1, index: s.boxes.at(-1)!.slots.findIndex((m) => !m) };
    const fits = make();
    s.set(last, fits);
    expect(s.find(fits)).not.toBeNull();
    const extra = make();
    s.set({ box: last.box, index: s.boxes.at(-1)!.slots.findIndex((m) => !m) }, extra);
    expect(s.find(extra)).toBeNull();
    expect([...s.all()].length).toBe(1000);
  });

  it("loads with valid checksums", () => {
    const s = load(blankLGPE());
    expect(s).toBeInstanceOf(SaveLGPE);
    expect(s.checks.length).toBe(21);
    expect(s.checksOk).toBe(true);
    expect(s.game).toBe("Let's Go, Pikachu!");
    expect(load(blankLGPE(true)).game).toBe("Let's Go, Eevee!");
    expect(s.trainer).toMatchObject({ name: "ABC", tid: 12345, sid: 54321, gender: 0, money: 3000, hours: 12, minutes: 34, seconds: 56 });
    expect(s.boxes.length).toBe(34);
    expect(s.boxes.reduce((n, b) => n + b.slots.length, 0)).toBe(1000);
    expect(s.pockets.map((p) => p.slots.length)).toEqual([60, 108, 200, 150, 50, 150, 150]);
    expect(s.monExt).toBe("pb7");
  });

  it("reports a block whose checksum is wrong", () => {
    const file = blankLGPE();
    file[LGPE.misc + 4] ^= 1;
    const s = load(file);
    expect(s.checksOk).toBe(false);
    expect(s.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(["Block 5"]);
    expect(load(s.export()).checksOk).toBe(true);
  });

  it("exports an untouched save byte for byte", () => {
    for (const file of [blankLGPE(), blankLGPE(true), three()]) expect(load(file).export()).toEqual(file);
  });

  it("decodes Pokémon laid out by hand", () => {
    const s = load(three());
    expect(s.party.map((m) => m.species)).toEqual([25, 26]);
    expect(s.boxes[0].slots[0]!.species).toBe(150);
    expect(s.boxes[0].slots[1]).toBeNull();
    const p = s.party[0];
    expect(p).toMatchObject({
      bad: false, dirty: false, ec: 0, species: 25, form: 8, tid: 12345, sid: 54321, exp: 1000, level: 10,
      ability: 9, abilityNum: 1, markings: 5, pid: 0x12345678, nature: 0, fateful: true, genderId: 0,
      nickname: "Sparky", isNicknamed: true, isEgg: false, moves: [84, 0, 0, 0], pp: [7, 8, 9, 10], ppUps: [0, 1, 2, 3],
      relearn: [45, 0, 0, 0], ivs: [31, 31, 31, 31, 31, 31], otName: "ABC", otGender: 1, friendship: 70,
      metDate: [2018, 11, 16], eggDate: [0, 0, 0], metLocation: 3, metLevel: 5, ball: 4, originGame: 42, language: 2,
      hp: 11,
    });
    expect(p.x).toMatchObject({ avHp: 1, avAtk: 2, avDef: 3, avSpe: 4, avSpA: 5, avSpD: 6, height: 100, weight: 200,
      htHp: 1, htAtk: 0, htDef: 0, htSpe: 1, htSpA: 0, htSpD: 0, handler: 0, htGender: 1 });
    expect(p.xs.htName).toBe("Handler");
    expect(s.info(p)!.s).toEqual([45, 80, 50, 120, 75, 60]);
    expect(s.formOptions(p)).toEqual([[0, "Normal"], [8, "Partner"]]);
    expect(s.info(s.party[1])!.t).toEqual(["Electric", "Psychic"]);
    expect(s.formOptions(s.party[1])).toEqual([[0, "Normal"], [1, "Alola"]]);
    expect(s.gender(s.party[1])).toBe("F");
    expect(s.gender(s.boxes[0].slots[0]!)).toBe("-");
    expect(s.nature(s.boxes[0].slots[0]!)).toBe(15);
  });

  it("writes an edited Pokémon back without disturbing its neighbours or its unknown fields", () => {
    const file = three();
    const s = load(file);
    const mewtwo = s.boxes[0].slots[0]!;
    mewtwo.nickname = "Edited";
    mewtwo.x.avSpA = 150;
    mewtwo.dirty = true;
    const out = s.export();
    expect(slot(out, 0)).toEqual(slot(file, 0));
    expect(slot(out, 2)).toEqual(slot(file, 2));
    expect(pointers(out)).toEqual(pointers(file));
    const plain = decrypt7b(slot(out, 1));
    expect(plain[0x30]).toBe(0xa5);
    expect(plain[0xac]).toBe(77);
    expect(plain[0xa2]).toBe(33);
    expect(plain[0xec]).toBe(100);
    expect(u16(plain, 0xf2)).toBe(s.stats(mewtwo)[0]);
    expect(u16(plain, 0xfe)).toBe(cp7b(mewtwo));
    const next = load(out);
    expect(next.checksOk).toBe(true);
    expect(view(next.boxes[0].slots[0])).toEqual(view(mewtwo));
    expect(next.export()).toEqual(out);
  });

  it("carries edits through export and reload", () => {
    const s = load(blankLGPE());
    s.set({ box: PARTY, index: 0 }, custom(s, 25, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 150, 70));
    for (let i = 0; i < 65; i++) s.set({ box: 33, index: 9 }, custom(s, 1 + ((i * 7) % 151), 1 + i));
    s.set({ box: 20, index: 3 }, custom(s, 809, 42));
    const shiny = custom(s, 808, 9);
    s.setShiny(shiny, true);
    s.set({ box: 33, index: 9 }, shiny);
    expect(s.find(shiny)).toEqual({ box: 2, index: 6 });
    expect(s.boxes[2].slots[7]).toBeNull();
    Object.assign(s.trainer, { name: "Chase", tid: 1, sid: 65535, money: 9999999, hours: 999, minutes: 59, seconds: 58, gender: 1 });
    s.pockets[0].slots[0] = { item: 17, qty: 42 };
    s.pockets[1].slots[5] = { item: 328, qty: 1 };
    s.pockets[2].slots[0] = { item: 50, qty: 999 };
    s.pockets[2].slots[1] = { item: 1057, qty: 3 };
    s.pockets[4].slots[0] = { item: 4, qty: 99 };
    s.pockets[6].slots[0] = { item: 872, qty: 1 };
    const before = state(s);
    const out = s.export();
    const next = load(out);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 2, index: 6 })!)).toBe(true);
    expect(pointers(out)).toEqual([67, 68, 1001, 1001, 1001, 1001, 1001, 69]);
    expect(out[LGPE.status + 0x108]).toBe(1);
    expect(out.subarray(0xb8800)).toEqual(blankLGPE().subarray(0xb8800));
    expect(next.export()).toEqual(out);
  });

  it("keeps party pointers right when Pokémon move between party and storage", () => {
    const a = load(three());
    a.move({ box: 0, index: 0 }, { box: PARTY, index: 2 });
    a.move({ box: PARTY, index: 1 }, { box: 0, index: 0 });
    expect(a.party.map((m) => m.species)).toEqual([25, 150]);
    const out = a.export();
    expect(pointers(out)).toEqual([0, 1, 1001, 1001, 1001, 1001, 0, 3]);
    expect(slot(out, 0)).toEqual(slot(three(), 0));
    expect(slot(out, 2)).toEqual(slot(three(), 2));
    const was = decrypt7b(slot(three(), 1));
    const now = decrypt7b(slot(out, 1));
    expect(now[0xec]).toBe(100);
    expect(u16(now, 0xf2)).toBe(stats7b(a.party[1])[0]);
    expect(now.subarray(0, 0xe8)).toEqual(was.subarray(0, 0xe8));

    const b = load(out);
    expect(b.checksOk).toBe(true);
    expect(b.party.map((m) => m.species)).toEqual([25, 150]);
    expect(b.boxes[0].slots[0]!.species).toBe(26);
    b.move({ box: PARTY, index: 1 }, { box: 3, index: 3 });
    b.move({ box: PARTY, index: 0 }, { box: 0, index: 5 });
    expect(b.party.length).toBe(1);
    b.set({ box: 0, index: 0 }, null);
    const c = load(b.export());
    expect(c.party.map((m) => m.species)).toEqual([25]);
    expect(c.boxes[0].slots.slice(0, 2).map((m) => m?.species)).toEqual([150, undefined]);
    expect(pointers(c.export())).toEqual([0, 1001, 1001, 1001, 1001, 1001, 0, 2]);
    expect(decode7b(slot(c.export(), 2), false)).toBeNull();
  });

  it("repoints the partner when the list is rearranged", () => {
    const s = load(blankLGPE(false, [MEWTWO, RAICHU, PIKACHU].map(encryptPB7), [1], 2));
    s.set({ box: 0, index: 0 }, null);
    const out = s.export();
    expect(pointers(out)).toEqual([1, 1001, 1001, 1001, 1001, 1001, 0, 2]);
    expect(decode7b(slot(out, 0), false)!.species).toBe(25);
    expect(slot(out, 0)).toEqual(encryptPB7(PIKACHU));
    expect(slot(out, 1)).toEqual(encryptPB7(RAICHU));
    expect(decode7b(slot(out, 2), false)).toBeNull();
    const next = load(out);
    expect(next.party.map((m) => m.species)).toEqual([26]);
    expect(next.boxes[0].slots[0]!.species).toBe(25);
  });

  it("never lets the partner go, but it can still move around", () => {
    const partnerOf = (out: Uint8Array) => decode7b(slot(out, pointers(out)[6]), false);
    const s = load(blankLGPE(false, [MEWTWO, PIKACHU, RAICHU].map(encryptPB7), [0], 1));
    const pika = s.boxes[0].slots[0]!;
    expect(pika.species).toBe(25);
    expect(s.clearBox(0)).toBe(1);
    expect(s.find(pika)).toEqual({ box: 0, index: 0 });
    expect(s.boxes[0].slots[1]).toBeNull();
    expect(partnerOf(s.export())?.species).toBe(25);

    const at = s.find(pika)!;
    expect(s.canClear(at)).toBe(false);
    s.set(at, null);
    s.set(at, custom(s, 6, 50));
    expect(s.get(at)).toBe(pika);
    expect(partnerOf(s.export())?.species).toBe(25);

    s.move(at, { box: PARTY, index: 1 });
    expect(s.party[1]).toBe(pika);
    expect(s.canClear({ box: PARTY, index: 1 })).toBe(false);
    s.move({ box: PARTY, index: 1 }, { box: 2, index: 4 });
    expect(s.find(pika)).toEqual({ box: 0, index: 0 });
    const back = s.export();
    expect(pointers(back)[6]).toBe(1);
    expect(partnerOf(back)?.species).toBe(25);

    const again = { ...pika, x: { ...pika.x }, xs: { ...pika.xs }, nickname: "Again", dirty: true };
    s.set(s.find(pika)!, again);
    expect(s.find(again)).toEqual({ box: 0, index: 0 });
    expect(partnerOf(s.export())?.nickname).toBe("Again");
  });

  it("keeps the partner through undo, and won't turn it into something else", () => {
    const partnerOf = (out: Uint8Array) => decode7b(slot(out, pointers(out)[6]), false);
    const s = load(blankLGPE(false, [MEWTWO, PIKACHU, RAICHU].map(encryptPB7), [0], 1));
    const h = new History(s);
    const pika = s.boxes[0].slots[0]!;
    const again = { ...pika, x: { ...pika.x }, xs: { ...pika.xs }, nickname: "Again", dirty: true };
    s.set(s.find(pika)!, again);
    h.record(10_000);
    expect(h.undo()).toBe(true);
    expect(s.find(pika)).toEqual({ box: 0, index: 0 });
    expect(s.clearBox(0)).toBe(1);
    expect(s.find(pika)).toEqual({ box: 0, index: 0 });
    expect(pointers(s.export())[6]).not.toBe(1001);
    expect(partnerOf(s.export())?.species).toBe(25);

    expect(s.keepsKind(pika)).toBe(true);
    s.setSpecies(pika, 26);
    expect(pika.species).toBe(25);
    s.setSpecies(pika, 25);
    expect(pika.form).toBe(8);
  });

  it("won't let a plugin turn the partner back into a normal one", () => {
    const s = load(blankLGPE(false, [MEWTWO, PIKACHU, RAICHU].map(encryptPB7), [0], 1));
    const pika = s.boxes[0].slots[0]!;
    const api = makePluginApi(() => ({ save: s, learn: null, sel: null, box: 0, fresh: () => s.blank(), changed: () => {}, toast: () => {} }));
    api["save.set"](s.find(pika)!, { species: "Pikachu", level: 30 });
    api["save.set"](s.find(pika)!, { form: 0 });
    expect([pika.species, pika.form, pika.level]).toEqual([25, 8, 30]);
  });

  it("sorts and clears boxes without leaving gaps", () => {
    const s = load(blankLGPE());
    s.set({ box: PARTY, index: 0 }, custom(s, 25, 5));
    for (const n of [150, 4, 133, 1]) s.set({ box: 0, index: 29 }, custom(s, n, 10));
    s.sortBox(0);
    expect(s.boxes[0].slots.slice(0, 5).map((m) => m?.species)).toEqual([1, 4, 133, 150, undefined]);
    s.clearBox(0);
    expect(s.boxes[0].slots.every((m) => m === null)).toBe(true);
    expect(pointers(s.export())).toEqual([0, 1001, 1001, 1001, 1001, 1001, 1001, 1]);
  });

  it("will not hold more than the 1000 slots", () => {
    const filler = encryptPB7(plainPB7({ ec: 5, species: 19 }));
    const s = load(blankLGPE(false, Array.from({ length: 1000 }, () => filler), [0], 1001));
    expect(s.party.length).toBe(1);
    expect(s.boxes[33].slots[8]).not.toBeNull();
    expect(s.boxes[33].slots[9]).toBeNull();
    s.set({ box: 33, index: 9 }, custom(s, 1, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 1, 5));
    expect(s.boxes[33].slots[9]).toBeNull();
    expect(s.party.length).toBe(1);
    s.move({ box: 0, index: 0 }, { box: PARTY, index: 1 });
    expect(s.party.length).toBe(2);
  });

  it("flags corrupted Pokémon and keeps them byte for byte", () => {
    const file = three();
    file[LGPE.storage + LGPE.slot + 0x40] ^= 0xff;
    sealLGPE(file);
    const s = load(file);
    const bad = s.boxes[0].slots[0]!;
    expect(bad.bad).toBe(true);
    expect(s.export()).toEqual(file);
    s.party[0].nickname = "Changed";
    s.party[0].dirty = true;
    s.move({ box: 0, index: 0 }, { box: PARTY, index: 2 });
    const out = s.export();
    expect(slot(out, 1)).toEqual(slot(file, 1));
    expect(pack7b(bad, true)).toEqual(slot(file, 1));
    expect(load(out).party[2].bad).toBe(true);
  });

  it("writes the bag as packed 32-bit entries", () => {
    const file = blankLGPE();
    const w = (o: number, item: number, qty: number, flags = 0) => {
      const v = (item | (qty << 15) | flags) >>> 0;
      w16(file, LGPE.items + o, v & 0xffff);
      w16(file, LGPE.items + o + 2, v >>> 16);
    };
    w(0, 17, 5, 0x40000000);
    w(4, 18, 6);
    w(0x818, 4, 20);
    sealLGPE(file);
    const s = load(file);
    expect(s.pockets[0].slots.slice(0, 3)).toEqual([{ item: 17, qty: 5 }, { item: 18, qty: 6 }, { item: 0, qty: 0 }]);
    expect(s.pockets[4].slots[0]).toEqual({ item: 4, qty: 20 });
    expect(s.export()).toEqual(file);
    s.pockets[0].slots[0].qty = 999;
    s.pockets[0].slots[1] = { item: 0, qty: 0 };
    s.pockets[0].slots[9] = { item: 709, qty: 2 };
    const out = s.export();
    const entry = (o: number) => (u16(out, LGPE.items + o) | (u16(out, LGPE.items + o + 2) << 16)) >>> 0;
    expect(entry(0)).toBe((17 | (999 << 15) | 0x40000000) >>> 0);
    expect(entry(4)).toBe(709 | (2 << 15));
    expect(entry(8)).toBe(0);
    expect(out.subarray(LGPE.items + 0xf0, LGPE.items + 0xd90)).toEqual(file.subarray(LGPE.items + 0xf0, LGPE.items + 0xd90));
  });
});

describe("Let's Go Pokémon", () => {
  const s = load(blankLGPE());

  it("round-trips through every block order", () => {
    const seen = new Set<number>();
    for (let sv = 0; sv < 32; sv++) {
      const m = custom(s, sv % 2 ? 1 + ((sv * 37) % 151) : 808 + (sv % 4 === 0 ? 1 : 0), 1 + sv * 3);
      m.ec = ((0x5a5 << 18) | (sv << 13) | ((sv * 977) & 0x1fff)) >>> 0;
      m.nickname = `Test-${sv}`;
      m.isNicknamed = true;
      m.xs.htName = "Trace";
      m.x.handler = sv % 2;
      m.x.htGender = sv % 2;
      seen.add(((m.ec >>> 13) & 31) % 24);
      const bytes = pack7b(m, false);
      expect(bytes.length).toBe(260);
      const back = decode7b(bytes, false)!;
      expect(back.bad).toBe(false);
      expect(view(back)).toEqual(view(m));
      expect(pack7b(back, false)).toEqual(bytes);
      expect(pack7b(decode7b(bytes, true)!, true)).toEqual(bytes);
      const plain = decrypt7b(bytes);
      expect(plain[0xec]).toBe(m.level);
      expect(u16(plain, 8)).toBe(m.species);
    }
    expect(seen.size).toBe(24);
  });

  it("agrees with an independent encryption of the same structure", () => {
    for (let sv = 0; sv < 24; sv++) {
      const plain = plainPB7({ ec: ((sv << 13) | 0x80000001) >>> 0, species: 1 + sv, exp: 5000 + sv });
      const m = decode7b(encryptPB7(plain), false)!;
      expect(m).toMatchObject({ bad: false, species: 1 + sv, exp: 5000 + sv, nickname: "Test", otName: "ABC" });
      const again = decrypt7b(m.raw!);
      plain.set(again.subarray(6, 8), 6);
      expect(again).toEqual(plain);
    }
  });

  it("matches known stat values", () => {
    const pikachu = s.blank();
    s.setSpecies(pikachu, 25);
    s.setLevel(pikachu, 50);
    pikachu.ivs = [31, 31, 31, 31, 31, 31];
    pikachu.friendship = 0;
    s.setNature(pikachu, 0);
    expect(s.stats(pikachu)).toEqual([110, 75, 60, 110, 70, 70]);
    expect(cp7b(pikachu)).toBe(1485);
    s.setNature(pikachu, 10);
    pikachu.friendship = 255;
    [10, 20, 30, 40, 50, 60].forEach((v, i) => { pikachu.x[["avHp", "avAtk", "avDef", "avSpe", "avSpA", "avSpD"][i]] = v; });
    expect(s.stats(pikachu)).toEqual([120, 93, 96, 173, 127, 137]);
    pikachu.ivs = [0, 0, 0, 0, 0, 0];
    for (const k of ["htHp", "htAtk", "htDef", "htSpe", "htSpA", "htSpD"]) pikachu.x[k] = 1;
    expect(s.stats(pikachu)).toEqual([120, 93, 96, 173, 127, 137]);

    const mewtwo = s.blank();
    s.setSpecies(mewtwo, 150);
    s.setLevel(mewtwo, 100);
    expect(mewtwo.exp).toBe(1250000);
    mewtwo.ivs = [31, 31, 31, 31, 31, 31];
    mewtwo.friendship = 255;
    s.setNature(mewtwo, 15);
    for (const k of ["avHp", "avAtk", "avDef", "avSpe", "avSpA", "avSpD"]) mewtwo.x[k] = 200;
    expect(s.stats(mewtwo)).toEqual([553, 453, 437, 525, 615, 437]);
    expect(cp7b(mewtwo)).toBe(10000);

    const lapras = s.blank();
    s.setSpecies(lapras, 131);
    s.setLevel(lapras, 38);
    s.setNature(lapras, 20);
    Object.assign(lapras, { ivs: [28, 25, 14, 23, 7, 14], friendship: 70 });
    expect(s.stats(lapras)).toEqual([157, 72, 72, 60, 73, 91]);
    expect(cp7b(lapras)).toBe(1197);
    expect(size7b(s.info(lapras)!, 64, 124)).toEqual([200.1960906982422, 1752.0533447265625]);
    const sandshrew = s.blank();
    s.setSpecies(sandshrew, 27);
    sandshrew.form = 1;
    s.setLevel(sandshrew, 27);
    s.setNature(sandshrew, 11);
    Object.assign(sandshrew, { ivs: [5, 31, 31, 16, 2, 28], friendship: 70 });
    [1, 1, 4, 1, 4, 3].forEach((v, i) => { sandshrew.x[["avHp", "avAtk", "avDef", "avSpe", "avSpA", "avSpD"][i]] = v; });
    expect(s.stats(sandshrew)).toEqual([66, 55, 59, 34, 14, 34]);
    expect(cp7b(sandshrew)).toBe(444);
    expect(s.gender(mewtwo)).toBe("-");
    expect(s.canSetGender(mewtwo)).toBe(false);
  });

  it("keeps species-dependent fields in line", () => {
    const m = s.blank();
    expect(m.nickname).toBe("Bulbasaur");
    expect(m).toMatchObject({ otName: "ABC", tid: 12345, sid: 54321, originGame: 42, language: 2, ability: 65, abilityNum: 1 });
    s.setSpecies(m, 26);
    expect(m.nickname).toBe("Raichu");
    expect(s.abilityOptions(m)).toEqual([[0, "Static"], [2, "Lightning Rod (H)"]]);
    s.setAbility(m, 2);
    expect(m).toMatchObject({ ability: 31, abilityNum: 4 });
    expect(s.abilityValue(m)).toBe(2);
    m.form = 1;
    s.fixup(m);
    expect(m.ability).toBe(207);
    expect(s.abilityValue(m)).toBe(0);
    s.setSpecies(m, 113);
    expect(s.gender(m)).toBe("F");
    s.setSpecies(m, 32);
    expect(m.nickname).toBe("Nidoran♂");
    expect(s.gender(m)).toBe("M");
    s.setSpecies(m, 25);
    expect(s.canSetGender(m)).toBe(true);
    s.setGender(m, "F");
    expect(s.gender(m)).toBe("F");
    for (const shiny of [true, false, true]) {
      s.setShiny(m, shiny);
      expect(s.isShiny(m)).toBe(shiny);
    }
    s.setNature(m, 7);
    expect(s.nature(m)).toBe(7);
    expect(s.cleanText("A\u0000B\nC", 12)).toBe("ABC");
    expect(s.cleanText("abcdefghijklmnop", 12)).toBe("abcdefghijkl");
    expect(s.lists.balls.length).toBeGreaterThan(0);
    expect(s.lists.locations.some(([id]) => id === 50)).toBe(true);
    expect(s.data.items.get(1057)).toBe("Magmar Candy");
  });

  it("recalculates the absolute size only when it has to", () => {
    const m = custom(s, 25, 20);
    m.x.height = 255;
    m.x.weight = 255;
    const plain = decrypt7b(pack7b(m, false));
    const f = new DataView(plain.buffer);
    expect(f.getFloat32(0x2c, true)).toBeCloseTo(56, 3);
    expect(f.getFloat32(0xe4, true)).toBeCloseTo(100.8, 3);
    const loaded = decode7b(encryptPB7(plainPB7({ ec: 77, species: 25, height: 10, weight: 10 })), false)!;
    loaded.nickname = "Same size";
    loaded.dirty = true;
    expect(new DataView(decrypt7b(pack7b(loaded, false)).buffer).getFloat32(0x2c, true)).toBe(0);
  });

  it("exports and imports single Pokémon files", () => {
    const m = custom(s, 150, 70);
    m.nickname = "MEWTWO!";
    const file = s.exportMon(m)!;
    expect(file.length).toBe(260);
    expect(u16(file, 8)).toBe(150);
    expect(u16(file, 0x40)).toBe("M".charCodeAt(0));
    const back = s.importMon(file)!;
    expect(view(back)).toEqual(view(m));
    expect(back.dirty).toBe(true);
    expect(view(s.importMon(pack7b(m, false))!)).toEqual(view(m));
    expect(s.importMon(decrypt7b(encryptPB7(plainPB7({ ec: 9, species: 133, form: 1 }))))!).toMatchObject({ species: 133, form: 1 });
    expect(s.importMon(new Uint8Array(260))).toBeNull();
    expect(s.importMon(new Uint8Array(100))).toBeNull();
    const junk = new Uint8Array(260).fill(0x5a);
    expect(s.importMon(junk)).toBeNull();
  });
});
