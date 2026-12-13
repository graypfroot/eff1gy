import { describe, expect, it } from "vitest";
import { PARTY, type Mon, type SaveFile } from "../src/lib/model";
import { decodeMon, encodePlain, packMon } from "../src/lib/n3ds/pkm";
import { decryptPk, encryptPk, handMadePk, pkChecksum, r16, r32, w16, type Shape } from "./fixtures-n3ds";

export interface Variant {
  kind: string;
  make: () => Uint8Array;
  shape: Shape;
  game: string;
  pockets: number[];
  reseal: (file: Uint8Array) => Uint8Array;
  sealed: (file: Uint8Array) => boolean;
}

export interface Spec {
  gen: 6 | 7;
  open: (file: Uint8Array) => SaveFile;
  detect: (file: Uint8Array) => boolean;
  variants: Variant[];
  foreign: Uint8Array[];
  item: (id: number, qty: number) => number[];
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
    pockets: s.pockets.map((p) => p.slots.filter((x) => x.item && x.qty)),
    currentBox: s.currentBox,
  };
}

export function custom(s: SaveFile, species: number, level: number): Mon {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 0, 3);
  m.evs = [252, 0, 4, 252, 0, 0];
  m.item = 234;
  m.friendship = 200;
  m.relearn = [33, 45, 0, 0];
  m.metLocation = 8;
  s.fixup(m);
  return m;
}

export function suite(spec: Spec) {
  const { gen, open } = spec;
  const last = spec.variants[spec.variants.length - 1];
  const pack = (s: SaveFile, m: Mon, party: boolean) => packMon({ gen, data: s.data }, m, party, s.info(m));

  describe(`Gen ${gen} Pokémon`, () => {
    const s = open(last.make());
    const codec = { gen, data: s.data };

    it("reads a hand-made structure field by field", () => {
      const plain = handMadePk({ gen, ec: 0x12345678, species: 6, nickname: "Zard♀" });
      for (const bytes of [plain, encryptPk(plain)]) {
        const m = s.importMon(bytes)!;
        expect(m.bad).toBe(false);
        expect(m).toMatchObject({
          ec: 0x12345678, species: 6, form: 0, item: 234, tid: 11111, sid: 22222, exp: 125000, level: 50,
          ability: 66, abilityNum: 1, pid: 0xdeadbeef, nature: 3, fateful: true, genderId: 1,
          evs: [4, 252, 0, 252, 0, 0], pokerus: 0x21, nickname: "Zard♀", isNicknamed: true, isEgg: false,
          moves: [53, 394, 89, 337], pp: [15, 15, 10, 15], ppUps: [0, 3, 2, 1], relearn: [52, 10, 0, 0],
          ivs: [31, 30, 29, 28, 27, 26], otName: "Calem", friendship: 200,
          eggDate: [2013, 10, 12], metDate: [2014, 11, 21], eggLocation: 60002, metLocation: 8,
          ball: 11, metLevel: 1, otGender: 1, originGame: gen === 6 ? 24 : 30, language: 2,
        });
        expect(m.xs.htName).toBe("Hilda");
        expect(m.x).toMatchObject({
          htGender: 1, handler: 1, htFriendship: 77, htAffection: 5, otAffection: 9, country: 49, region: 7, consoleRegion: 1,
          cool: 10, beauty: 20, cute: 30, smart: 40, tough: 50, sheen: 60,
        });
        if (gen === 6) {
          expect(m.markings).toBe(0b100101);
          expect(m.x.encounterType).toBe(4);
        } else {
          expect(m.x).toMatchObject({
            markCircle: 1, markTriangle: 2, markSquare: 0, markHeart: 0, markStar: 1, markDiamond: 2,
            hyperHP: 1, hyperAtk: 0, hyperDef: 1, hyperSpA: 0, hyperSpD: 0, hyperSpe: 1,
          });
        }
        expect(s.exportMon(m)).toEqual(plain);
        expect(s.gender(m)).toBe("F");
      }
      expect(r16(plain, 0x48)).toBe(0x2640);
      const m = s.importMon(plain)!;
      m.nickname = "Zardy♂";
      expect(r16(s.exportMon(m)!, 0x40 + 10)).toBe(0xe08e);
      expect(s.importMon(s.exportMon(m)!)!.nickname).toBe("Zardy♂");
    });

    it("reads forms from the form bits", () => {
      const megaX = s.importMon(handMadePk({ gen, ec: 1, species: 6, form: 1, nickname: "X" }))!;
      expect(megaX.form).toBe(1);
      expect(s.info(megaX)!.t).toEqual(["Fire", "Dragon"]);
      expect(s.info(megaX)!.n).toBe("Charizard-Mega-X");
      expect(s.formOptions(megaX)).toEqual([[0, "Normal"], [1, "Mega-X"], [2, "Mega-Y"]]);
      expect(s.formOptions(custom(s, 1, 5))).toEqual([]);
    });

    it("round-trips through every block order, in box and party layouts", () => {
      const seen = new Set<number>();
      for (let i = 0; i < 64; i++) {
        const m = custom(s, 1 + ((i * 37) % s.data.maxSpecies), 1 + ((i * 7) % 100));
        m.ec = (((i % 32) << 13) | (i * 0x9e3779b1 & 0xfff80000) | (i * 977 & 0x1fff)) >>> 0;
        m.nickname = "Test-" + (i % 10);
        m.isNicknamed = true;
        m.xs.htName = i % 2 ? "Someone" : "";
        m.x.handler = i % 2;
        m.x.htFriendship = i;
        m.status = i % 3;
        seen.add(((m.ec >>> 13) & 31) % 24);

        const stored = pack(s, m, false);
        expect(stored.length).toBe(232);
        const plain = encodePlain(codec, m);
        expect(r16(plain, 6)).toBe(pkChecksum(plain));
        expect(stored).toEqual(encryptPk(plain));
        expect(decryptPk(stored)).toEqual(plain);

        const box = decodeMon(codec, stored, false)!;
        expect(box.bad).toBe(false);
        expect(view(box)).toEqual({ ...view(m), status: 0 });

        const inParty = pack(s, m, true);
        expect(inParty.length).toBe(260);
        const party = decodeMon(codec, inParty, true)!;
        expect(view(party)).toEqual(view(m));
        expect(party.hp).toBe(-1);
        const tail = decryptPk(inParty);
        expect(tail[0xec]).toBe(m.level);
        const stats = s.stats(m);
        expect(r16(tail, 0xf0)).toBe(stats[0]);
        expect([0xf2, 0xf4, 0xf6, 0xf8, 0xfa, 0xfc].map((o) => r16(tail, o))).toEqual(stats);

        expect(pack(s, party, true)).toBe(party.raw);
        expect(pack(s, party, false)).toEqual(box.raw);
        expect(pack(s, box, false)).toBe(box.raw);
        box.status = m.status;
        expect(pack(s, box, true)).toEqual(inParty);
      }
      expect(seen.size).toBe(24);
    });

    it("keeps bytes it does not model when a Pokémon is edited", () => {
      const plain = handMadePk({ gen, ec: 77, species: 6, nickname: "Keep" });
      plain.set([1, 2, 3, 4, 5, 6, 7, 8], 0x30);
      plain.set([9, 9, 9], 0x4a);
      plain.set([4, 3, 2, 1], 0xa4);
      w16(plain, 0x06, pkChecksum(plain));
      const m = s.importMon(plain)!;
      s.setLevel(m, 77);
      m.item = 1;
      const out = s.exportMon(m)!;
      expect(out.subarray(0x30, 0x38)).toEqual(plain.subarray(0x30, 0x38));
      expect(out.subarray(0x4a, 0x4d)).toEqual(plain.subarray(0x4a, 0x4d));
      expect(out.subarray(0xa4, 0xa8)).toEqual(plain.subarray(0xa4, 0xa8));
      expect(r16(out, 0x0a)).toBe(1);
      expect(r16(out, 6)).toBe(pkChecksum(out));
    });

    it("flags corrupted data instead of decoding it", () => {
      const good = pack(s, custom(s, 25, 20), false);
      for (const ofs of [40, 6, 4]) {
        const bytes = good.slice();
        bytes[ofs] ^= 0x5a;
        const m = decodeMon(codec, bytes, false)!;
        expect(m.bad).toBe(true);
        expect(pack(s, m, false)).toEqual(bytes);
        expect(pack(s, m, true).subarray(0, 232)).toEqual(bytes);
        expect(s.exportMon(m)).toBeNull();
        expect(s.importMon(bytes)).toBeNull();
      }
      const plain = encodePlain(codec, custom(s, 25, 20));
      w16(plain, 0x08, s.data.maxSpecies + 1);
      w16(plain, 0x06, pkChecksum(plain));
      expect(decodeMon(codec, encryptPk(plain), false)!.bad).toBe(true);
      expect(decodeMon(codec, new Uint8Array(232), false)).toBeNull();
      expect(decodeMon(codec, encryptPk(new Uint8Array(232)), false)).toBeNull();
      expect(s.importMon(new Uint8Array(100))).toBeNull();
    });

    it("matches known stat values", () => {
      const garchomp = s.blank();
      s.setSpecies(garchomp, 445);
      s.setLevel(garchomp, 100);
      garchomp.ivs = [31, 31, 31, 31, 31, 31];
      garchomp.evs = [4, 252, 0, 252, 0, 0];
      s.setNature(garchomp, 13);
      expect(s.stats(garchomp)).toEqual([358, 359, 226, 333, 176, 206]);
      expect(garchomp.exp).toBe(1250000);
      s.setNature(garchomp, 3);
      expect(s.stats(garchomp)).toEqual([358, 394, 226, 303, 176, 206]);

      const blissey = s.blank();
      s.setSpecies(blissey, 242);
      s.setLevel(blissey, 100);
      blissey.ivs = [31, 31, 31, 31, 31, 31];
      blissey.evs = [252, 0, 252, 0, 0, 0];
      s.setNature(blissey, 5);
      expect(s.stats(blissey).slice(0, 3)).toEqual([714, 50, 130]);
      expect(blissey.exp).toBe(800000);

      const shedinja = s.blank();
      s.setSpecies(shedinja, 292);
      s.setLevel(shedinja, 80);
      expect(s.stats(shedinja)[0]).toBe(1);

      const pikachu = s.blank();
      s.setSpecies(pikachu, 25);
      s.setLevel(pikachu, 50);
      pikachu.ivs = [0, 0, 0, 0, 0, 0];
      pikachu.evs = [0, 0, 0, 0, 0, 0];
      s.setNature(pikachu, 0);
      expect(s.stats(pikachu)).toEqual([95, 60, 45, 95, 55, 55]);

      const charizard = s.blank();
      s.setSpecies(charizard, 6);
      s.setLevel(charizard, 100);
      charizard.ivs = [31, 31, 31, 31, 31, 31];
      charizard.evs = [0, 0, 0, 0, 0, 0];
      s.setNature(charizard, 0);
      expect(s.stats(charizard)[1]).toBe(204);
      charizard.form = 1;
      s.fixup(charizard);
      expect(s.stats(charizard)[1]).toBe(296);
      expect(charizard.ability).toBe(181);
    });

    it("exports and imports single Pokémon files", () => {
      expect(s.monExt).toBe(`pk${gen}`);
      for (const [species, level] of [[25, 12], [150, 70], [479, 40], [s.data.maxSpecies, 100]]) {
        const m = custom(s, species, level);
        m.isEgg = species === 25;
        m.fateful = species === 150;
        m.eggLocation = 60002;
        m.eggDate = [2015, 2, 28];
        m.markings = gen === 6 ? 0b101010 : 0;
        if (gen === 7) Object.assign(m.x, { markHeart: 2, hyperSpA: 1 });
        s.fixup(m);
        const file = s.exportMon(m)!;
        expect(file.length).toBe(232);
        expect(r16(file, 0x08)).toBe(species);
        expect(r32(file, 0x10)).toBe(m.exp);
        expect(r16(file, 0x06)).toBe(pkChecksum(file));
        const back = s.importMon(file)!;
        expect(view(back)).toEqual(view(m));
        const long = new Uint8Array(260);
        long.set(file);
        expect(view(s.importMon(long)!)).toEqual(view(m));
        expect(view(s.importMon(encryptPk(long))!)).toEqual(view(m));
      }
    });

    it("keeps species, form, gender, ability and shininess consistent", () => {
      const m = custom(s, 280, 30);
      expect(s.canSetGender(m)).toBe(true);
      s.setGender(m, "F");
      expect(s.gender(m)).toBe("F");
      s.setSpecies(m, 81);
      expect(s.gender(m)).toBe("-");
      expect(s.canSetGender(m)).toBe(false);
      expect(m.nickname).toBe("Magnemite");
      s.setSpecies(m, 113);
      expect(s.gender(m)).toBe("F");

      const g = custom(s, 444, 30);
      expect(s.abilityOptions(g)).toEqual([[1, "Sand Veil"], [4, "Rough Skin (Hidden)"]]);
      expect(s.abilityValue(g)).toBe(1);
      s.setAbility(g, 4);
      expect([g.ability, g.abilityNum]).toEqual([24, 4]);
      expect(s.abilityValue(g)).toBe(4);
      s.setSpecies(g, 1);
      expect([g.ability, g.abilityNum]).toEqual([34, 4]);
      const r = custom(s, 479, 30);
      expect(s.abilityOptions(r)).toEqual([[1, "Levitate"]]);
      expect(s.formOptions(r).map(([, name]) => name)).toEqual(["Normal", "Heat", "Wash", "Frost", "Fan", "Mow"]);

      for (const shiny of [true, false, true, true, false]) {
        s.setShiny(m, shiny);
        expect(s.isShiny(m)).toBe(shiny);
      }
      expect(((m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 16).toBe(false);
      s.setNature(m, 17);
      expect(s.nature(m)).toBe(17);
      expect(s.cleanText("AB\u0000C😀DEFGHIJKLMNOP", 12)).toBe("ABCDEFGHIJKL");
    });
  });

  describe.each(spec.variants)(`Gen ${gen} save ($kind)`, (v) => {
    const file = v.make();
    const shape = v.shape;
    const slot = (box: number, index: number) => shape.boxes + (box * 30 + index) * 232;
    const last = shape.boxCount - 1;

    it("is recognised, and only as this generation", () => {
      expect(spec.detect(file)).toBe(true);
      expect(spec.detect(file.subarray(0, file.length - 1))).toBe(false);
      const noMagic = file.slice();
      noMagic[file.length - 0x1f0] = 0;
      expect(spec.detect(noMagic)).toBe(false);
      for (const other of spec.foreign) expect(spec.detect(other)).toBe(false);
      expect(() => open(noMagic)).toThrow();

      const s = open(file);
      expect(s.gen).toBe(gen);
      expect(s.game).toBe(v.game);
      expect(s.trainer).toEqual({ name: "ABC", tid: 12345, sid: 54321, gender: 0, money: 3000, coins: 0, hours: 12, minutes: 34, seconds: 56 });
      expect(s.party).toEqual([]);
      expect(s.boxes.length).toBe(shape.boxCount);
      expect(s.boxes.every((b) => b.slots.length === 30 && b.slots.every((m) => m === null))).toBe(true);
      expect(s.boxes[0].name).toBe("Box 1");
      expect(s.boxes[last].name).toBe(`Box ${shape.boxCount}`);
      expect(s.currentBox).toBe(2);
      expect(s.pockets.length).toBe(v.pockets.length);
      expect(s.pockets.every((p) => p.slots.every((x) => x.item === 0) && p.items.length > 0)).toBe(true);
      expect(s.lists.balls.length).toBe(gen === 6 ? 25 : 26);
      expect(s.lists.locations.length).toBeGreaterThan(100);
    });

    it("checks every block checksum on load", () => {
      const s = open(file);
      expect(s.checks.filter((c) => c.name.startsWith("Block")).length).toBe(shape.blocks.length);
      expect(s.checksOk).toBe(true);
      expect(v.sealed(file)).toBe(true);
      for (const i of [0, 17, shape.blocks.length - 1]) {
        const broken = file.slice();
        broken[shape.blocks[i][0] + shape.blocks[i][1] - 1] ^= 1;
        const bad = open(broken).checks.filter((c) => !c.ok).map((c) => c.name);
        expect(bad).toEqual([`Block ${i}`]);
      }
    });

    it("exports an untouched save byte for byte", () => {
      expect(open(file).export()).toEqual(file);
      const s = open(file);
      s.boxes[0].name = s.boxes[0].name + "";
      Object.assign(s.trainer, { ...s.trainer });
      s.currentBox = s.currentBox + 0;
      s.pockets[0].slots[0] = { ...s.pockets[0].slots[0] };
      expect(s.export()).toEqual(file);
    });

    it("carries edits through export and reload", () => {
      const s = open(file);
      s.set({ box: PARTY, index: 0 }, custom(s, 255, 5));
      s.set({ box: PARTY, index: 1 }, custom(s, 384, 70));
      s.set({ box: 0, index: 0 }, custom(s, 151, 100));
      s.set({ box: 7, index: 13 }, custom(s, 6, 36));
      s.set({ box: last, index: 29 }, custom(s, s.data.maxSpecies, 42));
      const shiny = s.get({ box: last, index: 29 })!;
      s.setShiny(shiny, true);
      const mega = s.get({ box: 7, index: 13 })!;
      mega.form = 2;
      mega.xs.htName = "Rival";
      Object.assign(mega.x, { handler: 1, htGender: 1, htFriendship: 123 });
      s.fixup(mega);
      s.boxes[3].name = "Stuff ♂♀";
      s.boxes[last].name = "0123456789ABCDEF";
      s.currentBox = 5;
      Object.assign(s.trainer, { name: "Serena", tid: 1, sid: 65535, money: 9999999, hours: 999, minutes: 59, seconds: 58, gender: 1 });
      s.pockets[0].slots[0] = { item: 1, qty: 42 };
      s.pockets[0].slots[5] = { item: 234, qty: 999 };
      s.pockets[1].slots[0] = { item: s.pockets[1].items[0], qty: 1 };
      s.pockets[2].slots[2] = { item: s.pockets[2].items[3], qty: 1 };
      s.pockets[3].slots[0] = { item: s.pockets[3].items[0], qty: 7 };
      s.pockets[s.pockets.length - 1].slots[1] = { item: s.pockets[s.pockets.length - 1].items[1], qty: 1 };
      const before = state(s);

      const out = s.export();
      expect(out.length).toBe(file.length);
      expect(v.sealed(out)).toBe(true);
      const next = open(out);
      expect(next.checksOk).toBe(true);
      expect(state(next)).toEqual(before);
      expect(next.isShiny(next.get({ box: last, index: 29 })!)).toBe(true);
      expect(next.info(next.get({ box: 7, index: 13 })!)!.n).toBe("Charizard-Mega-Y");
      expect(next.export()).toEqual(out);
      expect(s.export()).toEqual(out);

      expect(r16(out, shape.status)).toBe(1);
      expect(r16(out, shape.status + 2)).toBe(65535);
      expect(out[shape.status + 5]).toBe(1);
      expect(String.fromCharCode(...[0, 2, 4, 6, 8, 10].map((o) => r16(out, shape.trainerName + o)))).toBe("Serena");
      expect(r16(out, shape.trainerName + 12)).toBe(0);
      expect(r32(out, shape.money)).toBe(9999999);
      expect([r16(out, shape.playTime), out[shape.playTime + 2], out[shape.playTime + 3]]).toEqual([999, 59, 58]);
      expect(out[shape.currentBox]).toBe(5);
      expect(r16(out, shape.boxNames + 3 * 0x22 + 12)).toBe(0xe08e);
      expect(out[shape.party + 6 * 260]).toBe(2);
      expect(r16(decryptPk(out.subarray(shape.party + 260, shape.party + 520)), 0x08)).toBe(384);
      expect(r16(decryptPk(out.subarray(slot(0, 0), slot(0, 0) + 232)), 0x08)).toBe(151);
      const stored = decryptPk(out.subarray(slot(7, 13), slot(7, 13) + 232));
      expect([r16(stored, 0x08), stored[0x1d] >> 3, stored[0x93], stored[0xa2]]).toEqual([6, 2, 1, 123]);
      const touched = new Set<number>();
      for (let i = 0; i < out.length - 0x200; i++) {
        if (out[i] !== file[i]) touched.add(shape.blocks.findIndex(([o, len]) => i >= o && i < o + len));
      }
      expect(touched.has(-1)).toBe(false);
      expect(touched.size).toBeLessThanOrEqual(8);
    });

    it("moves between party and boxes and refreshes party stats", () => {
      const s = open(file);
      s.set({ box: PARTY, index: 0 }, custom(s, 1, 10));
      s.set({ box: PARTY, index: 1 }, custom(s, 7, 15));
      s.set({ box: 2, index: 4 }, custom(s, 4, 20));
      const a = open(s.export());
      expect(a.party.map((m) => m.species)).toEqual([1, 7]);
      const moved = a.get({ box: 2, index: 4 })!;
      const boxBytes = moved.raw!.slice();
      a.move({ box: 2, index: 4 }, { box: PARTY, index: 2 });
      a.move({ box: PARTY, index: 0 }, { box: 2, index: 5 });
      a.set({ box: PARTY, index: 0 }, null);
      a.move({ box: PARTY, index: 0 }, { box: 0, index: 0 });
      const out = a.export();
      const b = open(out);
      expect(b.party.map((m) => m.species)).toEqual([4]);
      expect(b.get({ box: 2, index: 5 })!.species).toBe(1);
      expect(b.get({ box: 2, index: 4 })).toBeNull();
      expect(b.checksOk).toBe(true);
      expect(v.sealed(out)).toBe(true);
      const party = out.subarray(shape.party, shape.party + 260);
      expect(party.subarray(0, 232)).toEqual(boxBytes);
      const tail = decryptPk(party);
      expect(tail[0xec]).toBe(20);
      const stats = b.stats(b.party[0]);
      expect([0xf2, 0xf4, 0xf6, 0xf8, 0xfa, 0xfc].map((o) => r16(tail, o))).toEqual(stats);
      expect(r16(tail, 0xf0)).toBe(stats[0]);
      expect(out[shape.party + 6 * 260]).toBe(1);
      const blank = encryptPk(new Uint8Array(260));
      expect(out.subarray(shape.party + 260, shape.party + 520)).toEqual(blank);
      expect(out.subarray(slot(2, 4), slot(2, 4) + 232)).toEqual(blank.subarray(0, 232));

      b.setLevel(b.party[0], 55);
      b.party[0].hp = 3;
      const c = open(b.export());
      expect(c.party[0].level).toBe(55);
      expect(c.party[0].hp).toBe(3);
      const again = decryptPk(c.party[0].raw!);
      expect(again[0xec]).toBe(55);
      expect(r16(again, 0xf2)).toBe(c.stats(c.party[0])[0]);
    });

    it("preserves Pokémon it cannot decode", () => {
      const s0 = open(file);
      const good = pack(s0, custom(s0, 25, 20), false);
      const broken = good.slice();
      broken[100] ^= 0xff;
      const poked = file.slice();
      poked.set(broken, slot(4, 2));
      poked.set(good, slot(4, 3));
      v.reseal(poked);

      const s = open(poked);
      expect(s.checksOk).toBe(true);
      const bad = s.get({ box: 4, index: 2 })!;
      expect(bad.bad).toBe(true);
      expect(s.get({ box: 4, index: 3 })!.species).toBe(25);
      expect(s.export()).toEqual(poked);

      s.move({ box: 4, index: 2 }, { box: last, index: 0 });
      s.move({ box: 4, index: 3 }, { box: PARTY, index: 0 });
      const out = s.export();
      expect(out.subarray(slot(last, 0), slot(last, 0) + 232)).toEqual(broken);
      expect(out.subarray(shape.party, shape.party + 232)).toEqual(good);
      const next = open(out);
      expect(next.get({ box: last, index: 0 })!.bad).toBe(true);
      expect(next.party[0].species).toBe(25);
      expect(next.export()).toEqual(out);
    });

    it("reads and writes the bag where the layout puts it", () => {
      const poked = file.slice();
      const ids = open(file).pockets.map((p) => p.items);
      v.pockets.forEach((ofs, p) => {
        poked.set(spec.item(ids[p][0], p === 0 ? 5 : 1), ofs);
        poked.set(spec.item(ids[p][1], 1), ofs + 4);
      });
      v.reseal(poked);
      const s = open(poked);
      s.pockets.forEach((pocket, p) => {
        expect(pocket.slots.filter((x) => x.item)).toEqual([{ item: ids[p][0], qty: p === 0 ? 5 : 1 }, { item: ids[p][1], qty: 1 }]);
        expect(pocket.maxQty === 1 || pocket.maxQty === 999).toBe(true);
      });
      expect(s.export()).toEqual(poked);

      s.pockets[0].slots[0] = { item: 0, qty: 0 };
      s.pockets[0].slots[9] = { item: ids[0][4], qty: 321 };
      const out = s.export();
      expect([...out.subarray(v.pockets[0], v.pockets[0] + 12)]).toEqual([...spec.item(ids[0][1], 1), ...spec.item(ids[0][4], 321), 0, 0, 0, 0]);
      expect(out.subarray(v.pockets[1], v.pockets[1] + 8)).toEqual(poked.subarray(v.pockets[1], v.pockets[1] + 8));
      expect(v.sealed(out)).toBe(true);
      expect(open(out).pockets[0].slots.slice(0, 3)).toEqual([{ item: ids[0][1], qty: 1 }, { item: ids[0][4], qty: 321 }, { item: 0, qty: 0 }]);
    });
  });
}
