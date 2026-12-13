import { describe, expect, it } from "vitest";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { decryptSave, encryptSave, readBlocks, writeBlocks } from "../src/lib/scblock/block";
import { hashValid } from "../src/lib/scblock/crypto";
import { decodePk, decryptPk, encryptPk, packPk, shuffleOrder, type PkLayout } from "../src/lib/scblock/pkm";
import { isGen1, isGen2 } from "../src/lib/gb";
import { isGen3 } from "../src/lib/gen3";
import { blankGen1, blankGen2, blankGen3 } from "./fixtures";
import {
  blockOf, buildSave, ecFor, makePk, noise, parseSave, rehash, saveHash, type FBlock, type PkShape, type PkSpec,
} from "./fixtures-scblock";

export interface Kit {
  name: string;
  blocks: () => FBlock[];
  open: (file: Uint8Array) => SaveFile;
  is: (file: Uint8Array) => boolean;
  others: ((file: Uint8Array) => boolean)[];
  layout: PkLayout;
  shape: PkShape;
  keys: { box: number; party: number };
  boxSlot: number;
  partySlot: number;
  countAt: number;
  boxStats: boolean;
  version: number;
  species: [number, number, number];
  trainer: { name: string; tid: number; sid: number; gender: number; money: number; hours: number; minutes: number; seconds: number };
  bag: { pocket: number; item: number; start: number }[];
  extras: Record<string, number>;
}

export function view(m: Mon | null) {
  if (!m) return null;
  const { raw, rawOt, rawNick, rawParty, dirty, hp, ...rest } = m;
  void raw; void rawOt; void rawNick; void rawParty; void dirty; void hp;
  return rest;
}

export function state(s: SaveFile) {
  return {
    trainer: s.trainer,
    party: s.party.map(view),
    boxes: s.boxes.map((b) => ({ name: b.name, slots: b.slots.map(view) })),
    pockets: s.pockets.map((p) => p.slots.filter((x) => x.item && x.qty).sort((a, b) => a.item - b.item)),
    currentBox: s.currentBox,
  };
}

const spec = (kit: Kit, n: number, over: Partial<PkSpec> = {}): PkSpec => ({
  ec: ecFor(n % 32, 0x1000 + n),
  pid: 0x01020304 + n * 0x01010101,
  species: kit.species[n % 3],
  tid: kit.trainer.tid,
  sid: kit.trainer.sid,
  exp: 1000 + n * 777,
  nature: n % 25,
  evs: [n, 0, 4, 252, 0, 0],
  ivs: [31, n % 32, 0, 31, 15, 7],
  moves: [33, 45, 0, 0],
  pp: [35, 40, 0, 0],
  nickname: `Mon${n}`,
  nicknamed: true,
  ot: kit.trainer.name,
  version: kit.version,
  metLoc: 30,
  metLevel: 5,
  otGender: kit.trainer.gender,
  ...over,
});

const tail = (seed: number) => noise(0x10, seed);

export function planted(kit: Kit) {
  const blocks = kit.blocks();
  const box = blocks.find((b) => b.key === kit.keys.box)!.data;
  const party = blocks.find((b) => b.key === kit.keys.party)!.data;
  const partyMons = [0, 1].map((n) => makePk(kit.shape, spec(kit, n, { tail: tail(n + 1) })));
  partyMons.forEach((pk, i) => party.set(pk, i * kit.partySlot));
  if (kit.countAt >= 0) party[kit.countAt] = partyMons.length;
  const boxMons: [box: number, slot: number, bytes: Uint8Array][] = [];
  [[0, 0], [0, 29], [1, 5], [17, 12], [31, 29]].forEach(([b, i], k) => {
    const pk = makePk(kit.shape, spec(kit, 10 + k * 5, kit.boxStats ? { tail: tail(50 + k) } : {}));
    box.set(pk, (b * 30 + i) * kit.boxSlot);
    boxMons.push([b, i, pk]);
  });
  const broken = makePk(kit.shape, spec(kit, 3, kit.boxStats ? { tail: tail(9) } : {}));
  broken[0x30] ^= 0x55;
  box.set(broken, (2 * 30 + 7) * kit.boxSlot);
  return { file: buildSave(blocks), partyMons, boxMons, broken };
}

function custom(s: SaveFile, kit: Kit, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.evs = [252, 0, 4, 252, 0, 0];
  m.ivs = [31, 30, 29, 28, 27, 26];
  m.item = kit.bag[0].item;
  m.friendship = 200;
  m.nickname = "Edited";
  m.isNicknamed = true;
  m.markings = 0x0555;
  m.metLocation = 44;
  m.eggLocation = 60002;
  m.eggDate = [2021, 12, 31];
  m.relearn = [33, 0, 0, 0];
  m.fateful = true;
  m.ball = 11;
  m.pokerus = 0x21;
  Object.assign(m.x, kit.extras, { hyperAtk: 1, hyperSpD: 1, height: 200, weight: 13, htGender: 1 });
  m.xs.htName = "Hop";
  s.setNature(m, 13);
  s.fixup(m);
  return m;
}

export function switchSuite(kit: Kit) {
  const blank = () => buildSave(kit.blocks());
  const reopen = (s: SaveFile) => {
    const out = s.export();
    return { out, next: kit.open(out) };
  };

  describe(`${kit.name}: container`, () => {
    it("is detected, and only as itself", () => {
      const file = blank();
      expect(kit.is(file)).toBe(true);
      for (const other of kit.others) expect(other(file)).toBe(false);
      expect(isGen1(file) || isGen2(file) || isGen3(file)).toBe(false);
      for (const old of [blankGen1(), blankGen2(true), blankGen2(false), blankGen3("E"), blankGen3("FRLG")]) {
        expect(kit.is(old)).toBe(false);
      }
    });

    it("rejects damaged, truncated and unrelated files", () => {
      const file = blank();
      const flipped = file.slice();
      flipped[flipped.length - 1] ^= 1;
      expect(kit.is(flipped)).toBe(false);
      const body = file.slice();
      body[1000] ^= 0x10;
      expect(kit.is(body)).toBe(false);
      expect(kit.is(file.slice(0, file.length - 7))).toBe(false);
      expect(kit.is(new Uint8Array(file.length))).toBe(false);
      expect(kit.is(noise(file.length, 99))).toBe(false);
      expect(kit.is(new Uint8Array(0x80000))).toBe(false);
      expect(kit.is(new Uint8Array(40))).toBe(false);
    });

    it("checks the hash at load", () => {
      const file = blank();
      expect(kit.open(file).checksOk).toBe(true);
      const bad = file.slice();
      bad[bad.length - 5] ^= 0x80;
      expect(kit.open(bad).checksOk).toBe(false);
    });

    it("reads every block type the same way the reference writer wrote it", () => {
      const file = blank();
      const want = parseSave(file);
      const { blocks, hashOk } = decryptSave(file);
      expect(hashOk).toBe(true);
      expect(blocks.length).toBe(want.length);
      const kinds = new Set<number>();
      blocks.forEach((b, i) => {
        expect(b.key).toBe(want[i].key);
        expect(b.type).toBe(want[i].type);
        expect(b.sub).toBe(want[i].sub ?? 0);
        expect(b.data).toEqual(want[i].data);
        kinds.add(b.type === 5 ? 100 + b.sub : b.type);
      });
      expect(kinds.size).toBe(3 + 1 + 10 + 10);
    });

    it("re-encrypts unchanged blocks to the original bytes", () => {
      const file = blank();
      const { blocks } = decryptSave(file);
      expect(encryptSave(blocks)).toEqual(file);
      for (const b of blocks) expect(readBlocks(writeBlocks([b]))).toEqual([b]);
    });

    it("exports an untouched save byte for byte", () => {
      expect(kit.open(blank()).export()).toEqual(blank());
      const { file } = planted(kit);
      const s = kit.open(file);
      expect(s.export()).toEqual(file);
      for (const [m] of s.all()) { s.stats(m); s.info(m); s.abilityOptions(m); s.formOptions(m); }
      expect(s.export()).toEqual(file);
    });

    it("recomputes the hash on export", () => {
      const s = kit.open(planted(kit).file);
      s.trainer.money = 4242;
      const out = s.export();
      expect(hashValid(out)).toBe(true);
      expect(out.subarray(out.length - 32)).toEqual(saveHash(out.subarray(0, out.length - 32)));
      expect(kit.is(out)).toBe(true);
    });
  });

  describe(`${kit.name}: save contents`, () => {
    it("reads the trainer, party, boxes and bag the fixture wrote", () => {
      const { file } = planted(kit);
      const s = kit.open(file);
      expect(s.trainer).toMatchObject(kit.trainer);
      expect(s.party.length).toBe(2);
      expect(s.boxes.length).toBe(32);
      expect(s.boxes.every((b) => b.slots.length === 30)).toBe(true);
      expect(s.currentBox).toBe(3);
      expect(s.boxes[4].name).toBe("Box 5");
      for (const { pocket, item, start } of kit.bag) {
        const have = s.pockets[pocket].slots.find((x) => x.item === item);
        expect(have?.qty ?? 0).toBe(start);
        expect(s.pockets[pocket].items).toContain(item);
      }
      const want = spec(kit, 0);
      const m = s.party[0];
      expect(m.bad).toBe(false);
      expect(m).toMatchObject({
        species: want.species, ec: want.ec, pid: want.pid, tid: want.tid, sid: want.sid, exp: want.exp,
        nature: want.nature, statNature: want.nature, evs: want.evs, ivs: want.ivs, moves: want.moves, pp: want.pp,
        nickname: "Mon0", isNicknamed: true, isEgg: false, otName: kit.trainer.name, originGame: kit.version,
        language: 2, metLocation: 30, metLevel: 5, otGender: kit.trainer.gender, ball: 4, friendship: 50, abilityNum: 1,
      });
      const far = s.boxes[31].slots[29]!;
      expect(far.species).toBe(spec(kit, 30).species);
      expect(far.nickname).toBe("Mon30");
      expect(s.boxes[0].slots[1]).toBeNull();
    });

    it("keeps edits to the trainer, party, boxes, box names and bag", () => {
      const s = kit.open(planted(kit).file);
      Object.assign(s.trainer, { name: "Victor", tid: 4321, sid: 8765, gender: 0, money: 123456, hours: 99, minutes: 58, seconds: 7 });
      s.set({ box: PARTY, index: 2 }, custom(s, kit, kit.species[1], 37));
      s.set({ box: 0, index: 3 }, custom(s, kit, kit.species[0], 50));
      s.set({ box: 9, index: 0 }, custom(s, kit, kit.species[2], 100));
      s.set({ box: 31, index: 28 }, custom(s, kit, kit.species[1], 1));
      s.set({ box: 1, index: 5 }, null);
      const edited = s.party[1];
      s.setLevel(edited, 64);
      edited.nickname = "Renamed";
      edited.otName = "Somebody";
      s.fixup(edited);
      s.boxes[0].name = "Favourites";
      s.boxes[31].name = "Sixteen chars ok";
      s.currentBox = 17;
      for (const { pocket, item } of kit.bag) {
        const slots = s.pockets[pocket].slots;
        const at = slots.findIndex((x) => x.item === item);
        slots[at >= 0 ? at : slots.findIndex((x) => !x.item)] = { item, qty: 1 };
      }
      const want = state(s);
      const { out, next } = reopen(s);
      expect(next.checksOk).toBe(true);
      expect(kit.is(out)).toBe(true);
      expect(state(next)).toEqual(want);
      expect(next.export()).toEqual(out);
    });

    it("writes an untouched Pokémon back byte for byte beside edited ones", () => {
      const { file, boxMons, partyMons } = planted(kit);
      const s = kit.open(file);
      s.boxes[0].slots[0]!.item = kit.bag[0].item;
      s.boxes[0].slots[0]!.dirty = true;
      s.setLevel(s.party[0], 80);
      s.trainer.money = 1;
      const out = s.export();
      const box = blockOf(out, kit.keys.box).data;
      const party = blockOf(out, kit.keys.party).data;
      const before = blockOf(file, kit.keys.box).data;
      const core = kit.layout.stored;
      boxMons.forEach(([b, i, bytes], k) => {
        const o = (b * 30 + i) * kit.boxSlot;
        const now = box.subarray(o, o + bytes.length);
        if (k === 0) expect(now).not.toEqual(bytes);
        else expect(now).toEqual(bytes);
      });
      expect(party.subarray(kit.partySlot, kit.partySlot + partyMons[1].length)).toEqual(partyMons[1]);
      expect(party.subarray(0, core)).not.toEqual(partyMons[0].subarray(0, core));
      const o = 0;
      expect(box.subarray(o + kit.boxSlot)).toEqual(before.subarray(o + kit.boxSlot));
    });

    it("moves Pokémon between party and boxes", () => {
      const { file, boxMons, partyMons } = planted(kit);
      const s = kit.open(file);
      const fromBox = s.boxes[17].slots[12]!;
      const fromParty = s.party[1];
      s.move({ box: 17, index: 12 }, { box: PARTY, index: 2 });
      s.move({ box: PARTY, index: 1 }, { box: 5, index: 5 });
      s.move({ box: 0, index: 0 }, { box: 0, index: 29 });
      expect(s.party.length).toBe(2);
      const want = state(s);
      const { out, next } = reopen(s);
      expect(state(next)).toEqual(want);
      expect(view(next.party[1])).toEqual(view(fromBox));
      expect(view(next.boxes[5].slots[5])).toEqual(view(fromParty));
      expect(next.boxes[17].slots[12]).toBeNull();

      const core = kit.layout.stored;
      const box = blockOf(out, kit.keys.box).data;
      const party = blockOf(out, kit.keys.party).data;
      if (kit.countAt >= 0) expect(party[kit.countAt]).toBe(2);
      expect(party.subarray(kit.partySlot, kit.partySlot + core)).toEqual(boxMons[3][2].subarray(0, core));
      const moved = (5 * 30 + 5) * kit.boxSlot;
      const size = kit.boxStats ? kit.layout.party : core;
      expect(box.subarray(moved, moved + size)).toEqual(partyMons[1].subarray(0, size));
      expect(box.subarray(0, boxMons[1][2].length)).toEqual(boxMons[1][2]);
      expect(box.subarray(29 * kit.boxSlot, 29 * kit.boxSlot + boxMons[0][2].length)).toEqual(boxMons[0][2]);
      const arrived = decryptPk(party.slice(kit.partySlot, kit.partySlot + kit.layout.party), kit.layout);
      const stats = next.stats(next.party[1]);
      expect(arrived[core]).toBe(next.party[1].level);
      expect([0, 1, 2, 3, 4, 5].map((i) => arrived[core + 2 + i * 2] | (arrived[core + 3 + i * 2] << 8))).toEqual(stats);
      expect(next.party[2]).toBeUndefined();
    });

    it("recalculates party stats for an edited Pokémon", () => {
      const s = kit.open(planted(kit).file);
      const m = s.party[0];
      s.setLevel(m, 77);
      m.evs = [4, 252, 0, 252, 0, 0];
      s.fixup(m);
      const stats = s.stats(m);
      expect(m.hp).toBe(0);
      const fainted = decryptPk(blockOf(s.export(), kit.keys.party).data.slice(0, kit.layout.party), kit.layout);
      expect(fainted[kit.layout.hpCur] | (fainted[kit.layout.hpCur + 1] << 8)).toBe(0);
      m.hp = -1;
      const out = s.export();
      const party = blockOf(out, kit.keys.party).data;
      const d = decryptPk(party.slice(0, kit.layout.party), kit.layout);
      const core = kit.layout.stored;
      expect(d[core]).toBe(77);
      expect([0, 1, 2, 3, 4, 5].map((i) => d[core + 2 + i * 2] | (d[core + 3 + i * 2] << 8))).toEqual(stats);
      expect(d[kit.layout.hpCur] | (d[kit.layout.hpCur + 1] << 8)).toBe(stats[0]);
    });

    it("clears slots and shrinks the party", () => {
      const { file } = planted(kit);
      const s = kit.open(file);
      s.set({ box: PARTY, index: 0 }, null);
      s.clearBox(0);
      const { next } = reopen(s);
      expect(next.party.length).toBe(1);
      expect(next.party[0].nickname).toBe("Mon1");
      expect(next.boxes[0].slots.every((x) => x === null)).toBe(true);
      expect(next.boxes[1].slots[5]?.nickname).toBe("Mon20");
    });
  });

  describe(`${kit.name}: Pokémon`, () => {
    it("flags a corrupted Pokémon and keeps it byte for byte", () => {
      const { file, broken } = planted(kit);
      const s = kit.open(file);
      const m = s.boxes[2].slots[7]!;
      expect(m.bad).toBe(true);
      expect(s.exportMon(m)).toBeNull();
      s.trainer.money = 77;
      s.move({ box: 2, index: 7 }, { box: 20, index: 20 });
      let out = s.export();
      let o = (20 * 30 + 20) * kit.boxSlot;
      expect(blockOf(out, kit.keys.box).data.subarray(o, o + broken.length)).toEqual(broken);
      const again = kit.open(out);
      expect(again.boxes[20].slots[20]!.bad).toBe(true);
      again.move({ box: 20, index: 20 }, { box: PARTY, index: 2 });
      out = again.export();
      const core = kit.layout.stored;
      o = 2 * kit.partySlot;
      expect(blockOf(out, kit.keys.party).data.subarray(o, o + core)).toEqual(broken.subarray(0, core));
      expect(kit.open(out).party[2].bad).toBe(true);
    });

    it("flags a Pokémon of a species the game does not have", () => {
      const blocks = kit.blocks();
      const box = blocks.find((b) => b.key === kit.keys.box)!.data;
      const alien = makePk(kit.shape, spec(kit, 4, { species: 0x7ff0, ...(kit.boxStats ? { tail: tail(4) } : {}) }));
      box.set(alien, 0);
      const file = buildSave(blocks);
      const s = kit.open(file);
      expect(s.boxes[0].slots[0]!.bad).toBe(true);
      expect(s.export()).toEqual(file);
    });

    it("decodes fixture Pokémon in every block order", () => {
      const L = kit.layout;
      const D = kit.open(blank()).data;
      const seen = new Set<number>();
      for (let sv = 0; sv < 32; sv++) {
        const want = spec(kit, sv, { ec: ecFor(sv, 77 + sv), tail: tail(sv) });
        const enc = makePk(kit.shape, want);
        seen.add(shuffleOrder(want.ec));
        const m = decodePk(enc, L, D, true, true)!;
        expect(m.bad).toBe(false);
        expect(m).toMatchObject({ ec: want.ec, pid: want.pid, species: want.species, exp: want.exp, nickname: `Mon${sv}`,
          otName: kit.trainer.name, moves: want.moves, ivs: want.ivs, evs: want.evs, nature: want.nature });
        expect(packPk(m, L, D, { stats: true })).toEqual(enc);
        expect(encryptPk(decryptPk(enc, L), L)).toEqual(enc);
      }
      expect(seen.size).toBe(24);
    });

    it("encodes and decodes its own Pokémon in every block order", () => {
      const s = kit.open(blank());
      const L = kit.layout;
      for (let sv = 0; sv < 32; sv++) {
        const m = custom(s, kit, kit.species[sv % 3], 1 + sv * 3);
        m.ec = ecFor(sv, 5 + sv);
        for (const stats of [true, false]) {
          const bytes = packPk(m, L, s.data, { stats });
          expect(bytes.length).toBe(stats ? L.party : L.stored);
          const back = decodePk(bytes, L, s.data, stats, false)!;
          expect(back.bad).toBe(false);
          expect(view(back)).toEqual(view(m));
          back.dirty = true;
          expect(packPk(back, L, s.data, { stats })).toEqual(bytes);
        }
      }
    });

    it("round-trips exportMon and importMon", () => {
      const s = kit.open(planted(kit).file);
      const mine = custom(s, kit, kit.species[2], 42);
      for (const m of [mine, s.party[0], s.boxes[17].slots[12]!]) {
        const bytes = s.exportMon(m)!;
        expect(bytes.length).toBe(kit.layout.party);
        expect(bytes[8] | (bytes[9] << 8)).toBe(m.species);
        const back = s.importMon(bytes)!;
        expect(view(back)).toEqual(view(m));
        expect(back.dirty).toBe(true);
        expect(view(s.importMon(encryptPk(bytes, kit.layout))!)).toEqual(view(m));
        expect(view(s.importMon(bytes.slice(0, kit.layout.stored))!)).toEqual(view(m));
        expect(s.exportMon(back)).toEqual(bytes);
      }
      expect(s.importMon(new Uint8Array(100))).toBeNull();
      expect(s.importMon(noise(kit.layout.party, 5))).toBeNull();
      expect(s.monExt).toBe(kit.layout.ext);
    });

    it("hands a stranger's Pokémon to this trainer on import", () => {
      const s = kit.open(blank());
      const foreign = makePk(kit.shape, spec(kit, 7, { ot: "Stranger", tid: 1, sid: 2 }));
      const m = s.importMon(decryptPk(foreign, kit.layout))!;
      expect(m.otName).toBe("Stranger");
      expect(m.x.handler).toBe(1);
      expect(m.xs.htName).toBe(kit.trainer.name);
      s.set({ box: 3, index: 3 }, m);
      const next = kit.open(s.export());
      expect(view(next.boxes[3].slots[3])).toEqual(view(m));
    });

    it("handles shininess, gender, nature and ability edits", () => {
      const s = kit.open(blank());
      const m = s.blank();
      expect(s.isShiny(m)).toBe(false);
      s.setShiny(m, true);
      expect(s.isShiny(m)).toBe(true);
      s.setShiny(m, false);
      expect(s.isShiny(m)).toBe(false);
      s.setNature(m, 3);
      expect([s.nature(m), m.statNature]).toEqual([3, 3]);
      m.statNature = 10;
      s.setNature(m, 5);
      expect([m.nature, m.statNature]).toEqual([5, 10]);
      const options = s.abilityOptions(m);
      expect(options.map(([v]) => v)).toEqual([1, 2, 4]);
      s.setAbility(m, 4);
      expect(m.abilityNum).toBe(4);
      expect(m.ability).toBe(s.info(m)!.ai![2]);
      expect(s.abilityValue(m)).toBe(4);
      if (s.canSetGender(m)) {
        s.setGender(m, "F");
        expect(s.gender(m)).toBe("F");
      }
      expect(s.cleanText("A\u0000B\tC" + "x".repeat(20), 12)).toBe("ABC" + "x".repeat(9));
      expect(s.defaultName(kit.species[0])).toBe(s.data.species[kit.species[0]]!.n);
      expect(s.lists.balls.length).toBeGreaterThan(20);
      expect(s.lists.games.some(([id]) => id === kit.version)).toBe(true);
      expect(s.lists.languages.some(([id]) => id === 2)).toBe(true);
    });
  });
}

export { rehash };
