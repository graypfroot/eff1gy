import { describe, expect, it } from "vitest";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { isBDSP } from "../src/lib/bdsp/detect";
import { isLGPE } from "../src/lib/lgpe/detect";
import { open, SaveBDSP } from "../src/lib/bdsp";
import { decode8b, decrypt8b, EMPTY, pack8b, stats8b } from "../src/lib/bdsp/pb8";
import { md5 } from "../src/lib/hash";
import { blankGen3 } from "./fixtures";
import { BDSP, blankBDSP, emptyPB8, encryptPB8, plainPB8, sealBDSP, type Revision } from "./fixtures-bdsp";
import { w16, w32 } from "./fixtures-lgpe";

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const u32 = (d: Uint8Array, o: number) => (u16(d, o) | (u16(d, o + 2) << 16)) >>> 0;
const partySlot = (d: Uint8Array, i: number) => d.slice(BDSP.party + i * BDSP.slot, BDSP.party + (i + 1) * BDSP.slot);
const boxSlot = (d: Uint8Array, box: number, i: number) =>
  d.slice(BDSP.boxes + (box * 30 + i) * BDSP.slot, BDSP.boxes + (box * 30 + i + 1) * BDSP.slot);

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

const load = (file: Uint8Array) => open(file) as SaveBDSP;

function custom(s: SaveFile, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.relearn = [33, 45, 0, 0];
  m.evs = [252, 0, 4, 252, 0, 0];
  m.item = 234;
  m.friendship = 200;
  m.pokerus = 0x23;
  m.x.htAtk = 1; m.x.htSpD = 1;
  m.x.cool = 255; m.x.sheen = 20;
  m.x.height = 0; m.x.weight = 255;
  m.markings = 0x0a51;
  m.metLevel = level;
  m.ball = 15;
  m.fateful = true;
  s.fixup(m);
  return m;
}

const GARCHOMP = plainPB8({ ec: 0x12345678, species: 445, exp: 156250, nature: 13, gender: 1, evs: [4, 252, 0, 252, 0, 0], nickname: "Chomp" });
const EGG = plainPB8({ ec: 0x0badf00d, species: 447, exp: 0, nickname: "Egg", egg: true, hp: 20, level: 1 });
const ROTOM = plainPB8({ ec: 0xfeedface, species: 479, form: 2, exp: 1000, gender: 2, hp: 30, level: 10 });
const three = (revision: Revision = 0x34) => blankBDSP(revision, false, [encryptPB8(ROTOM)],
  [[0, 0, encryptPB8(GARCHOMP)], [39, 29, encryptPB8(EGG)]]);

describe("BD/SP detection", () => {
  it("recognises each revision by size and number, and nothing else", () => {
    for (const revision of [0x25, 0x2c, 0x32, 0x34] as Revision[]) {
      const file = blankBDSP(revision);
      expect(file.length).toBe(BDSP.sizes[revision]);
      expect(isBDSP(file)).toBe(true);
      expect(isLGPE(file)).toBe(false);
      const wrong = file.slice();
      w32(wrong, 0, revision === 0x34 ? 0x25 : 0x34);
      expect(isBDSP(wrong)).toBe(false);
      expect(isBDSP(file.slice(0, file.length - 4))).toBe(false);
    }
    expect(isBDSP(new Uint8Array(0xe9828))).toBe(false);
    expect(isBDSP(blankGen3("E"))).toBe(false);
    expect(isBDSP(new Uint8Array(4))).toBe(false);
  });
});

describe.each([[0x25, "1.0"], [0x2c, "1.1"], [0x32, "1.2"], [0x34, "1.3"]] as [Revision, string][])("BD/SP save (revision %#x)", (revision, label) => {
  const file = blankBDSP(revision);

  it("loads with a valid hash", () => {
    const s = load(file);
    expect(s).toBeInstanceOf(SaveBDSP);
    expect(s.revision).toBe(label);
    expect(s.checksOk).toBe(true);
    expect(s.game).toBe("Brilliant Diamond");
    expect(load(blankBDSP(revision, true)).game).toBe("Shining Pearl");
    expect(s.trainer).toMatchObject({ name: "ABC", tid: 12345, sid: 54321, gender: 0, money: 3000, hours: 12, minutes: 34, seconds: 56 });
    expect(s.boxes.length).toBe(40);
    expect(s.boxes.map((b) => b.name).slice(0, 3)).toEqual(["Box 1", "Second", "Box 3"]);
    expect(s.currentBox).toBe(2);
    expect(s.boxes.every((b) => b.slots.length === 30 && b.slots.every((m) => m === null))).toBe(true);
    const zeroed = file.slice();
    zeroed.fill(0, BDSP.hash, BDSP.hash + 16);
    expect(md5(zeroed)).toEqual(file.subarray(BDSP.hash, BDSP.hash + 16));
  });

  it("reports a wrong hash and repairs it on export", () => {
    const broken = file.slice();
    broken[file.length - 1] ^= 1;
    const s = load(broken);
    expect(s.checksOk).toBe(false);
    expect(load(s.export()).checksOk).toBe(true);
  });

  it("exports an untouched save byte for byte", () => {
    expect(load(file).export()).toEqual(file);
    const filled = three(revision);
    expect(load(filled).export()).toEqual(filled);
  });

  it("carries edits through export and reload", () => {
    const s = load(file);
    s.set({ box: PARTY, index: 0 }, custom(s, 387, 5));
    s.set({ box: PARTY, index: 1 }, custom(s, 493, 70));
    s.set({ box: 0, index: 0 }, custom(s, 151, 100));
    s.set({ box: 0, index: 17 }, custom(s, 479, 33));
    s.set({ box: 7, index: 29 }, custom(s, 292, 42));
    s.set({ box: 39, index: 29 }, custom(s, 445, 42));
    s.setShiny(s.get({ box: 39, index: 29 })!, true);
    s.boxes[3].name = "STUFF";
    s.boxes[39].name = "Sixteen letters!";
    s.currentBox = 5;
    Object.assign(s.trainer, { name: "Lucas", tid: 1, sid: 65535, money: 999999, hours: 999, minutes: 59, seconds: 58, gender: 1 });
    s.pockets[0].slots[0] = { item: 45, qty: 42 };
    s.pockets[1].slots[0] = { item: 428, qty: 1 };
    s.pockets[2].slots[3] = { item: 427, qty: 5 };
    s.pockets[3].slots[0] = { item: 17, qty: 999 };
    s.pockets[4].slots[0] = { item: 149, qty: 7 };
    s.pockets[5].slots[0] = { item: 1, qty: 99 };
    s.pockets[5].slots[1] = { item: 4, qty: 10 };
    s.pockets[6].slots[0] = { item: 57, qty: 3 };
    s.pockets[7].slots[0] = { item: 1808, qty: 500 };
    const before = state(s);
    const out = s.export();
    const next = load(out);
    expect(next.checksOk).toBe(true);
    expect(state(next)).toEqual(before);
    expect(next.isShiny(next.get({ box: 39, index: 29 })!)).toBe(true);
    expect(out.length).toBe(file.length);
    expect(out[BDSP.party + 6 * BDSP.slot]).toBe(2);
    expect(out[BDSP.status + 0x24]).toBe(0);
    expect(out[BDSP.layout + 0x61d]).toBe(40);
    expect(out.subarray(0x7a328, BDSP.hash)).toEqual(file.subarray(0x7a328, BDSP.hash));
    expect(out.subarray(BDSP.hash + 16)).toEqual(file.subarray(BDSP.hash + 16));
    expect(out.subarray(0, BDSP.items)).toEqual(file.subarray(0, BDSP.items));
    expect(next.export()).toEqual(out);
  });
});

describe("BD/SP save contents", () => {
  it("decodes Pokémon laid out by hand", () => {
    const s = load(three());
    expect(s.party.map((m) => m.species)).toEqual([479]);
    const g = s.boxes[0].slots[0]!;
    expect(g).toMatchObject({
      bad: false, dirty: false, ec: 0x12345678, species: 445, form: 0, item: 234, tid: 12345, sid: 54321, exp: 156250,
      level: 50, ability: 24, abilityNum: 4, markings: 6, pid: 0x87654321, nature: 13, statNature: 13, fateful: true,
      genderId: 1, evs: [4, 252, 0, 252, 0, 0], pokerus: 0x41, nickname: "Chomp", isNicknamed: false, isEgg: false,
      moves: [89, 337, 14, 0], pp: [5, 6, 7, 8], ppUps: [3, 2, 1, 0], relearn: [33, 0, 0, 0], ivs: [31, 31, 31, 31, 31, 31],
      status: 3, otName: "ABC", otGender: 0, friendship: 150, originGame: 48, language: 2,
      eggDate: [2021, 11, 18], metDate: [2021, 11, 19], eggLocation: 60010, metLocation: 446, ball: 11, metLevel: 1, hp: -1,
    });
    expect(g.x).toMatchObject({ cool: 1, beauty: 2, cute: 3, smart: 4, tough: 5, sheen: 6, height: 111, weight: 222,
      htHp: 0, htAtk: 1, htDef: 1, htSpe: 0, htSpA: 0, htSpD: 0, handler: 1, htGender: 1, htLanguage: 5 });
    expect(g.xs.htName).toBe("Dawn");
    expect(s.abilityValue(g)).toBe(2);
    expect(s.abilityOptions(g)).toEqual([[0, "Sand Veil"], [2, "Rough Skin (H)"]]);
    expect(s.gender(g)).toBe("F");
    expect(s.boxes[39].slots[29]).toMatchObject({ species: 447, isEgg: true, nickname: "Egg" });
    expect(s.boxes[39].slots[28]).toBeNull();
    const rotom = s.party[0];
    expect(rotom).toMatchObject({ form: 2, hp: -1, genderId: 2 });
    expect(s.info(rotom)).toMatchObject({ n: "Rotom-Wash", t: ["Electric", "Water"] });
    expect(s.formOptions(rotom).map(([, n]) => n)).toEqual(["Normal", "Heat", "Wash", "Frost", "Fan", "Mow"]);
    expect(s.formOptions(g)).toEqual([]);
  });

  it("writes an edited Pokémon back without disturbing its neighbours or its unknown fields", () => {
    const file = three();
    const s = load(file);
    const g = s.boxes[0].slots[0]!;
    g.nickname = "Edited";
    g.isNicknamed = true;
    g.dirty = true;
    const out = s.export();
    expect(partySlot(out, 0)).toEqual(partySlot(file, 0));
    expect(boxSlot(out, 39, 29)).toEqual(boxSlot(file, 39, 29));
    expect(boxSlot(out, 39, 28)).toEqual(emptyPB8());
    const plain = decrypt8b(boxSlot(out, 0, 0));
    expect(plain[0x34]).toBe(0xa5);
    expect(plain[0x16]).toBe(4 | 8);
    expect(plain[0x112]).toBe(70);
    expect(plain[0xe8]).toBe(0xff);
    expect(plain[0x148]).toBe(50);
    expect(u16(plain, 0x14a)).toBe(184);
    expect(u16(plain, 0x8a)).toBe(184);
    const next = load(out);
    expect(next.checksOk).toBe(true);
    expect(view(next.boxes[0].slots[0])).toEqual(view(g));
    expect(next.export()).toEqual(out);
  });

  it("moves Pokémon between party and boxes", () => {
    const file = three();
    const a = load(file);
    a.move({ box: 0, index: 0 }, { box: PARTY, index: 1 });
    a.move({ box: PARTY, index: 0 }, { box: 2, index: 5 });
    a.move({ box: PARTY, index: 0 }, { box: 0, index: 0 });
    const out = a.export();
    const b = load(out);
    expect(b.checksOk).toBe(true);
    expect(b.party.map((m) => m.species)).toEqual([445]);
    expect(b.get({ box: 2, index: 5 })!.species).toBe(479);
    expect(b.get({ box: 0, index: 0 })).toBeNull();
    expect(out[BDSP.party + 6 * BDSP.slot]).toBe(1);
    expect(boxSlot(out, 2, 5)).toEqual(partySlot(file, 0));
    expect(boxSlot(out, 0, 0)).toEqual(EMPTY);
    expect(EMPTY).toEqual(emptyPB8());
    const was = decrypt8b(boxSlot(file, 0, 0));
    const now = decrypt8b(partySlot(out, 0));
    expect(now[0x148]).toBe(50);
    expect([0x14a, 0x14c, 0x14e, 0x150, 0x152, 0x154].map((o) => u16(now, o))).toEqual([184, 182, 115, 169, 90, 105]);
    expect(u16(now, 0x8a)).toBe(184);
    was.set(now.subarray(6, 8), 6);
    was.set(now.subarray(0x8a, 0x8c), 0x8a);
    expect(now.subarray(0, 0x148)).toEqual(was.subarray(0, 0x148));
    expect(out[BDSP.layout + 0x61d]).toBe(8);
  });

  it("flags corrupted Pokémon and keeps them byte for byte", () => {
    const file = three();
    file[BDSP.boxes + 0x60] ^= 0xff;
    sealBDSP(file);
    const s = load(file);
    const bad = s.boxes[0].slots[0]!;
    expect(bad.bad).toBe(true);
    expect(s.export()).toEqual(file);
    s.move({ box: 0, index: 0 }, { box: PARTY, index: 1 });
    s.party[0].nickname = "Changed";
    s.party[0].dirty = true;
    const out = s.export();
    expect(partySlot(out, 1)).toEqual(boxSlot(file, 0, 0));
    expect(pack8b(bad, false)).toEqual(boxSlot(file, 0, 0));
    expect(load(out).party[1].bad).toBe(true);
  });

  it("keeps box names and the bag as the game stores them", () => {
    const file = blankBDSP(0x34);
    const entry = (item: number, qty: number, seen: number, favourite: number, order: number) => {
      const o = BDSP.items + item * 16;
      w32(file, o, qty); w32(file, o + 4, seen); w32(file, o + 8, favourite); w16(file, o + 12, order);
    };
    entry(17, 5, 1, 1, 2);
    entry(18, 3, 1, 0, 1);
    entry(20, 0, 1, 0, 3);
    entry(4, 20, 0, 0, 1);
    sealBDSP(file);
    const s = load(file);
    expect(s.pockets.map((p) => p.name)).toEqual(["Items", "Key Items", "TMs", "Medicine", "Berries", "Balls", "Battle Items", "Treasures"]);
    expect(s.pockets[3].slots.slice(0, 3)).toEqual([{ item: 18, qty: 3 }, { item: 17, qty: 5 }, { item: 0, qty: 0 }]);
    expect(s.pockets[5].slots[0]).toEqual({ item: 4, qty: 20 });
    expect(s.export()).toEqual(file);

    s.pockets[3].slots[0] = { item: 0, qty: 0 };
    s.pockets[3].slots[1].qty = 10;
    s.pockets[3].slots[4] = { item: 28, qty: 7 };
    s.boxes[3].name = "STUFF";
    const out = s.export();
    const read = (item: number) => [0, 4, 8].map((k) => u32(out, BDSP.items + item * 16 + k)).concat(u16(out, BDSP.items + item * 16 + 12));
    expect(read(17)).toEqual([10, 1, 1, 1]);
    expect(read(18)).toEqual([0, 0, 0, 0]);
    expect(read(20)).toEqual([0, 0, 0, 0]);
    expect(read(28)).toEqual([7, 0, 0, 2]);
    expect(read(4)).toEqual([20, 0, 0, 1]);
    const name = (box: number) => Array.from({ length: 6 }, (_, i) => u16(out, BDSP.layout + box * 0x22 + i * 2));
    expect(name(3)).toEqual([..."STUFF"].map((c) => c.charCodeAt(0)).concat(0));
    expect(name(0)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(load(out).boxes.map((b) => b.name).slice(0, 4)).toEqual(["Box 1", "Second", "Box 3", "STUFF"]);
  });
});

describe("BD/SP Pokémon", () => {
  const s = load(blankBDSP(0x34));

  it("round-trips through every block order", () => {
    const seen = new Set<number>();
    for (let sv = 0; sv < 32; sv++) {
      const m = custom(s, 1 + ((sv * 37) % 493), 1 + sv * 3);
      m.ec = ((0x2a5a << 18) | (sv << 13) | ((sv * 977) & 0x1fff)) >>> 0;
      m.nickname = `Test-${sv}`;
      m.isNicknamed = true;
      m.xs.htName = "Barry";
      m.x.handler = sv % 2;
      m.x.htGender = sv % 2;
      m.x.htLanguage = 1 + (sv % 5);
      m.statNature = (m.nature + sv) % 25;
      m.isEgg = sv === 7;
      m.eggDate = [2022, 1 + (sv % 12), 1 + sv % 28];
      m.eggLocation = 60010;
      seen.add(((m.ec >>> 13) & 31) % 24);
      for (const party of [false, true]) {
        const bytes = pack8b(m, party);
        expect(bytes.length).toBe(0x158);
        const back = decode8b(bytes, party)!;
        expect(back.bad).toBe(false);
        expect(view(back)).toEqual(view(m));
        expect(pack8b(back, party)).toEqual(bytes);
        expect(pack8b(back, !party)).toEqual(bytes);
        const plain = decrypt8b(bytes);
        expect(plain[0x148]).toBe(m.level);
        expect(u16(plain, 8)).toBe(m.species);
      }
    }
    expect(seen.size).toBe(24);
  });

  it("agrees with an independent encryption of the same structure", () => {
    for (let sv = 0; sv < 24; sv++) {
      const plain = plainPB8({ ec: ((sv << 13) | 0x80000001) >>> 0, species: 1 + sv * 20, exp: 5000 + sv });
      const m = decode8b(encryptPB8(plain), false)!;
      expect(m).toMatchObject({ bad: false, species: 1 + sv * 20, exp: 5000 + sv, nickname: "Test", otName: "ABC" });
      const again = decrypt8b(m.raw!);
      plain.set(again.subarray(6, 8), 6);
      expect(again).toEqual(plain);
    }
  });

  it("matches known stat values", () => {
    const g = s.blank();
    s.setSpecies(g, 445);
    s.setLevel(g, 50);
    expect(g.exp).toBe(156250);
    g.ivs = [31, 31, 31, 31, 31, 31];
    g.evs = [4, 252, 0, 252, 0, 0];
    s.setNature(g, 13);
    expect(g.statNature).toBe(13);
    expect(s.stats(g)).toEqual([184, 182, 115, 169, 90, 105]);
    g.statNature = 3;
    expect(s.nature(g)).toBe(13);
    expect(s.stats(g)).toEqual([184, 200, 115, 154, 90, 105]);
    g.ivs = [0, 0, 0, 0, 0, 0];
    expect(s.stats(g)).toEqual([168, 182, 100, 138, 76, 90]);
    for (const k of ["htHp", "htAtk", "htDef", "htSpe", "htSpA", "htSpD"]) g.x[k] = 1;
    expect(stats8b(g)).toEqual([184, 200, 115, 154, 90, 105]);

    const blissey = s.blank();
    s.setSpecies(blissey, 242);
    s.setLevel(blissey, 100);
    blissey.ivs = [31, 31, 31, 31, 31, 31];
    blissey.evs = [252, 0, 0, 0, 0, 0];
    expect(s.stats(blissey)[0]).toBe(714);
    expect(blissey.exp).toBe(800000);
    expect(s.gender(blissey)).toBe("F");
    const wild = (species: number, level: number, nature: number, ivs: number[], evs: number[]) => {
      const m = s.blank();
      s.setSpecies(m, species);
      s.setLevel(m, level);
      s.setNature(m, nature);
      Object.assign(m, { ivs, evs });
      return s.stats(m);
    };
    expect(wild(454, 37, 7, [12, 8, 6, 23, 21, 11], [3, 17, 34, 20, 12, 0])).toEqual([112, 87, 63, 70, 77, 57]);
    expect(wild(481, 51, 2, [31, 22, 31, 31, 17, 15], [0, 0, 0, 0, 0, 0])).toEqual([158, 135, 127, 91, 120, 119]);
    const shedinja = s.blank();
    s.setSpecies(shedinja, 292);
    s.setLevel(shedinja, 100);
    expect(s.stats(shedinja)[0]).toBe(1);
    expect(s.gender(shedinja)).toBe("-");
  });

  it("keeps species-dependent fields in line", () => {
    const m = s.blank();
    expect(m.nickname).toBe("Turtwig");
    expect(m).toMatchObject({ otName: "ABC", tid: 12345, sid: 54321, originGame: 48, language: 2, ability: 65, abilityNum: 1,
      eggLocation: 65535, metLocation: 446 });
    s.setSpecies(m, 492);
    expect(s.formOptions(m)).toEqual([[0, "Land"], [1, "Sky"]]);
    expect(m.ability).toBe(30);
    m.form = 1;
    s.fixup(m);
    expect(m.ability).toBe(32);
    expect(s.info(m)!.s).toEqual([100, 103, 75, 127, 120, 75]);
    s.setSpecies(m, 493);
    expect(m.form).toBe(0);
    expect(s.formOptions(m).length).toBe(18);
    m.form = 9;
    expect(s.info(m)!.t).toEqual(["Fire"]);
    s.setSpecies(m, 282);
    expect(s.abilityOptions(m)).toEqual([[0, "Synchronize"], [1, "Trace"], [2, "Telepathy (H)"]]);
    s.setAbility(m, 1);
    expect(m).toMatchObject({ ability: 36, abilityNum: 2 });
    expect(s.abilityValue(m)).toBe(1);
    expect(s.canSetGender(m)).toBe(true);
    s.setGender(m, "F");
    expect(s.gender(m)).toBe("F");
    for (const shiny of [true, false, true]) {
      s.setShiny(m, shiny);
      expect(s.isShiny(m)).toBe(shiny);
    }
    m.nature = 1;
    m.statNature = 5;
    s.setNature(m, 2);
    expect([m.nature, m.statNature]).toEqual([2, 5]);
    expect(s.lists.balls[10]).toEqual([11, "Luxury Ball"]);
    expect(s.lists.games.some(([id]) => id === 49)).toBe(true);
    expect(s.data.items.get(427)).toBe("TM100");
  });

  it("exports and imports single Pokémon files", () => {
    const m = custom(s, 445, 70);
    m.nickname = "GARCHOMP!";
    const file = s.exportMon(m)!;
    expect(file.length).toBe(0x158);
    expect(u16(file, 8)).toBe(445);
    expect(file[0x148]).toBe(70);
    expect(u16(file, 0x58)).toBe("G".charCodeAt(0));
    const back = s.importMon(file)!;
    expect(view(back)).toEqual(view(m));
    expect(back.dirty).toBe(true);
    expect(view(s.importMon(file.slice(0, 0x148))!)).toEqual(view(m));
    expect(view(s.importMon(pack8b(m, false))!)).toEqual(view(m));
    expect(view(s.importMon(pack8b(m, false).slice(0, 0x148))!)).toEqual(view(m));
    expect(s.importMon(plainFile())!).toMatchObject({ species: 479, form: 2 });
    expect(s.importMon(new Uint8Array(0x148))).toBeNull();
    expect(s.importMon(new Uint8Array(100))).toBeNull();
    expect(s.importMon(new Uint8Array(0x158).fill(0x5a))).toBeNull();
    const t = load(blankBDSP(0x34));
    t.set({ box: PARTY, index: 0 }, t.importMon(file));
    expect(view(load(t.export()).party[0])).toEqual(view(m));
  });
});

function plainFile() {
  return decrypt8b(encryptPB8(ROTOM)).slice(0, 0x148);
}
