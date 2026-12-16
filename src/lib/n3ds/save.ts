import { localName } from "../names";
import { clamp, rand32, u16le, u32le, w16le, w32le } from "../bytes";
import type { GenData } from "../data";
import { crc16ccitt } from "../hash";
import { newMon, SaveFile, type Box, type Feature, type Gender, type Mon, type Option, type Pocket, type Trainer } from "../model";
import { BOX_SIZE, decrypt67, emptySlot, encrypt67, PARTY_SIZE } from "./crypto";
import { SIGNATURE_SIZE, signTable, verifyTable } from "./memecrypto";
import { MEMORY_KEYS, decodeMon, encodePlain, extraFields, HYPER_KEYS, isShiny67, MARK_KEYS, markingWord, packMon, salvageMon, statsOf, type Codec } from "./pkm";
import { readText, sanitizeText, writeText } from "./text";
import { placeEncounter } from "../encounters";
import type { RawBlock } from "../model";

const PER_BOX = 30;
const BOX_NAME_BYTES = 0x22;
const TRAINER_NAME_BYTES = 0x1a;
const FOOTER = 0x200;
const TABLE = 0x14;
const BEEF = 0x42454546;

export interface PocketDef {
  name: string;
  ofs: number;
  slots: number;
  maxQty: number;
  items: string;
}

export interface Layout {
  gen: 6 | 7;
  size: number;
  blocks: number[];
  game: string;
  titles: Record<number, string>;
  boxCount: number;
  items: number;
  status: number;
  party: number;
  misc: number;
  playTime: number;
  boxNames: number;
  boxes: number;
  money: number;
  language: number;
  trainerName: number;
  geo: [country: number, region: number, console: number];
  currentBox: number;
  teams?: number;
  signature?: { block: number; ofs: number; table: number };
  pockets: PocketDef[];
  clothes?: { block: number; step: number; items: (string | null)[] };
  data: GenData;
  maxItem: number;
}

export function expand(ranges: string): number[] {
  const out: number[] = [];
  for (const part of ranges.split(",")) {
    const [a, b = a] = part.split("-").map(Number);
    for (let i = a; i <= b; i++) out.push(i);
  }
  return out;
}

export function hasFooter(file: Uint8Array, size: number) {
  return file.length === size && u32le(file, size - 0x1f0) === BEEF;
}

export function crc16invert(d: Uint8Array) {
  let c = 0xffff;
  for (let i = 0; i < d.length; i++) {
    c ^= d[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
  }
  return ~c & 0xffff;
}

const BALLS = ["Master", "Ultra", "Great", "Poké", "Safari", "Net", "Dive", "Nest", "Repeat", "Timer", "Luxury",
  "Premier", "Dusk", "Heal", "Quick", "Cherish", "Fast", "Level", "Lure", "Heavy", "Love", "Friend", "Moon",
  "Sport", "Dream", "Beast"];

const GAMES: Option[] = [
  [1, "Sapphire"], [2, "Ruby"], [3, "Emerald"], [4, "FireRed"], [5, "LeafGreen"], [15, "Colosseum / XD"],
  [10, "Diamond"], [11, "Pearl"], [12, "Platinum"], [7, "HeartGold"], [8, "SoulSilver"],
  [20, "White"], [21, "Black"], [22, "White 2"], [23, "Black 2"],
  [24, "X"], [25, "Y"], [26, "Alpha Sapphire"], [27, "Omega Ruby"],
];
const GAMES_7: Option[] = [
  [30, "Sun"], [31, "Moon"], [32, "Ultra Sun"], [33, "Ultra Moon"], [34, "Pokémon GO"],
  [35, "Red (VC)"], [36, "Green (VC)"], [37, "Blue (VC)"], [38, "Yellow (VC)"],
  [39, "Gold (VC)"], [40, "Silver (VC)"], [41, "Crystal (VC)"],
];
const LANGUAGES: Option[] = [[1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"], [8, "KOR"]];

const FEATURES: Feature[] = ["ribbons", "item", "friendship", "pokerus", "pid", "ec", "sid", "trainerGender", "met", "metDate",
  "eggMet", "relearn", "egg", "fateful", "nicknamed", "otGender", "language", "origin", "ball"];

interface Snapshot {
  trainer: Trainer;
  currentBox: number;
  party: Mon[];
  boxes: (Mon | null)[][];
  boxNames: string[];
  pockets: string[];
  teams: (Mon | null)[];
}

export class Save3DS extends SaveFile {
  readonly gen: number;
  readonly game: string;
  readonly data: GenData;
  readonly nickLen = 12;
  readonly otLen = 12;
  readonly boxNameLen = 16;
  readonly maxMoney = 9_999_999;
  readonly maxCoins = 0;
  override readonly maxEv = 252;
  readonly features: ReadonlySet<Feature>;
  override readonly monExt: string;
  readonly version: number;
  readonly language: number;

  private file: Uint8Array;
  private L: Layout;
  private codec: Codec;
  private at: number[] = [];
  private loaded: Snapshot;

  constructor(file: Uint8Array, layout: Layout) {
    super();
    if (!hasFooter(file, layout.size)) throw new Error(`Not a Generation ${layout.gen} save`);
    const L = (this.L = layout);
    this.file = file.slice();
    const data = (this.data = L.data);
    this.gen = L.gen;
    this.codec = { gen: L.gen, data };
    this.monExt = `pk${L.gen}`;
    this.features = new Set<Feature>(L.gen === 6 ? [...FEATURES, "markings"] : FEATURES);
    this.extraFields = extraFields(L.gen);

    let ofs = 0;
    for (const len of L.blocks) {
      this.at.push(ofs);
      ofs += (len + 0x1ff) & ~0x1ff;
    }
    const f = this.file;
    L.blocks.forEach((_, i) => {
      this.checks.push({ name: `Block ${i}`, ok: this.blockCrc(f, i) === u16le(f, this.crcAt(i)) });
    });
    if (L.signature) this.checks.push({ name: "Signature", ok: verifyTable(this.signature(f), this.table(f)) });

    const st = this.at[L.status];
    this.version = f[st + 4];
    this.language = f[st + L.language];
    this.game = L.titles[this.version] ?? L.game;
    const pt = this.at[L.playTime];
    this.trainer = {
      name: readText(f, st + L.trainerName, TRAINER_NAME_BYTES),
      tid: u16le(f, st),
      sid: u16le(f, st + 2),
      gender: f[st + 5],
      money: u32le(f, this.at[L.misc] + L.money),
      coins: 0,
      hours: u16le(f, pt),
      minutes: f[pt + 2],
      seconds: f[pt + 3],
    };

    const party = this.at[L.party];
    const count = Math.min(6, f[party + 6 * PARTY_SIZE]);
    for (let i = 0; i < count; i++) {
      const m = decodeMon(this.codec, f.subarray(party + i * PARTY_SIZE, party + (i + 1) * PARTY_SIZE), true);
      if (m) this.party.push(m);
    }

    const names = this.at[L.boxNames];
    this.currentBox = clamp(f[names + L.currentBox], 0, L.boxCount - 1);
    for (let b = 0; b < L.boxCount; b++) {
      const box: Box = { name: readText(f, names + b * BOX_NAME_BYTES, BOX_NAME_BYTES), slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const o = this.slotAt(b, i);
        box.slots.push(decodeMon(this.codec, f.subarray(o, o + BOX_SIZE), false));
      }
      this.boxes.push(box);
    }

    const bag = this.at[L.items];
    for (const def of L.pockets) {
      const pocket: Pocket = { name: def.name, maxQty: def.maxQty, slots: [], items: expand(def.items).filter((id) => id <= L.maxItem) };
      for (let i = 0; i < def.slots; i++) {
        const [item, qty] = this.readItem(f, bag + def.ofs + i * 4);
        pocket.slots.push({ item, qty: item ? qty : 0 });
      }
      this.pockets.push(pocket);
    }

    this.lists = {
      balls: BALLS.slice(0, L.gen === 6 ? 25 : 26).map((name, i) => [i + 1, `${name} Ball`]),
      games: L.gen === 6 ? GAMES : [...GAMES, ...GAMES_7],
      languages: L.gen === 6 ? LANGUAGES : [...LANGUAGES, [9, "CHS"], [10, "CHT"]],
      locations: [...data.locations].sort((a, b) => a[0] - b[0]),
    };

    const teams: (Mon | null)[] = [];
    if (L.teams !== undefined) {
      for (let i = 0; i < 36; i++) {
        const v = u16le(f, names + L.teams + i * 2);
        teams.push(v & 0x8000 ? null : this.boxes[v >> 8]?.slots[v & 0xff] ?? null);
      }
    }
    this.loaded = {
      trainer: { ...this.trainer },
      currentBox: this.currentBox,
      party: [...this.party],
      boxes: this.boxes.map((b) => [...b.slots]),
      boxNames: this.boxes.map((b) => b.name),
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
      teams,
    };
  }

  private slotAt(box: number, index: number) {
    return this.at[this.L.boxes] + (box * PER_BOX + index) * BOX_SIZE;
  }

  private crcAt(i: number) {
    return this.L.size - FOOTER + TABLE + i * 8 + 6;
  }

  private signature(f: Uint8Array) {
    const s = this.L.signature!;
    const o = this.at[s.block] + s.ofs;
    return f.subarray(o, o + SIGNATURE_SIZE);
  }

  private table(f: Uint8Array) {
    const o = this.L.size - FOOTER;
    return f.subarray(o, o + this.L.signature!.table);
  }

  private blockCrc(f: Uint8Array, i: number) {
    const L = this.L;
    let block = f.subarray(this.at[i], this.at[i] + L.blocks[i]);
    if (L.gen === 6) return crc16ccitt(block);
    if (L.signature?.block === i) {
      block = block.slice();
      block.fill(0, L.signature.ofs, L.signature.ofs + SIGNATURE_SIZE);
    }
    return crc16invert(block);
  }

  private readItem(f: Uint8Array, o: number): [item: number, qty: number] {
    if (this.L.gen === 6) return [u16le(f, o), u16le(f, o + 2)];
    const v = u32le(f, o);
    return [v & 0x3ff, (v >>> 10) & 0x3ff];
  }

  export(): Uint8Array {
    const L = this.L;
    const out = this.file.slice();
    const t = this.trainer;

    const was = this.loaded.trainer;
    const st = this.at[L.status];
    if (t.name !== was.name) writeText(out, st + L.trainerName, TRAINER_NAME_BYTES, t.name, this.otLen, this.language, true);
    if (t.tid !== was.tid) w16le(out, st, t.tid);
    if (t.sid !== was.sid) w16le(out, st + 2, t.sid);
    if (t.gender !== was.gender) out[st + 5] = t.gender;
    if (t.money !== was.money) w32le(out, this.at[L.misc] + L.money, Math.min(t.money, this.maxMoney));
    const pt = this.at[L.playTime];
    if (t.hours !== was.hours) w16le(out, pt, t.hours);
    if (t.minutes !== was.minutes) out[pt + 2] = t.minutes;
    if (t.seconds !== was.seconds) out[pt + 3] = t.seconds;

    const party = this.at[L.party];
    for (let i = 0; i < 6; i++) {
      const m = this.party[i] ?? null;
      if (m === (this.loaded.party[i] ?? null) && !m?.dirty) continue;
      out.set(m ? packMon(this.codec, m, true, this.info(m)) : emptySlot(true), party + i * PARTY_SIZE);
    }
    if (this.party.length !== this.loaded.party.length) out[party + 6 * PARTY_SIZE] = this.party.length;

    const names = this.at[L.boxNames];
    if (this.currentBox !== this.loaded.currentBox) out[names + L.currentBox] = this.currentBox;
    this.boxes.forEach((box, b) => {
      if (box.name !== this.loaded.boxNames[b]) {
        writeText(out, names + b * BOX_NAME_BYTES, BOX_NAME_BYTES, box.name, this.boxNameLen, this.language, true);
      }
      box.slots.forEach((m, i) => {
        if (m === this.loaded.boxes[b][i] && !m?.dirty) return;
        out.set(m ? packMon(this.codec, m, false, this.info(m)) : emptySlot(false), this.slotAt(b, i));
      });
    });

    this.loaded.teams.forEach((m, i) => {
      if (!m) return;
      const loc = this.find(m);
      const o = names + L.teams! + i * 2;
      const v = loc && loc.box >= 0 ? (loc.box << 8) | loc.index : 0xffff;
      if (v !== u16le(out, o)) w16le(out, o, v);
    });

    const bag = this.at[L.items];
    this.pockets.forEach((pocket, p) => {
      if (JSON.stringify(pocket.slots) === this.loaded.pockets[p]) return;
      const def = L.pockets[p];
      const filled = pocket.slots.filter((x) => x.item && x.qty);
      const extra = new Map<number, number>();
      if (L.gen === 7) {
        for (let i = 0; i < def.slots; i++) {
          const v = u32le(this.file, bag + def.ofs + i * 4);
          if (v & 0x3ff && !extra.has(v & 0x3ff)) extra.set(v & 0x3ff, v & 0xfff00000);
        }
      }
      for (let i = 0; i < def.slots; i++) {
        const o = bag + def.ofs + i * 4;
        const item = filled[i]?.item ?? 0;
        const qty = Math.min(filled[i]?.qty ?? 0, L.gen === 7 ? 0x3ff : 0xffff);
        if (L.gen === 6) {
          w16le(out, o, item);
          w16le(out, o + 2, qty);
        } else {
          w32le(out, o, ((item & 0x3ff) | (qty << 10) | (extra.get(item) ?? 0)) >>> 0);
        }
      }
    });

    const closet = this.allClothes ? this.closet(out) : null;
    for (const [o, bit] of closet ?? []) out[o] |= bit;

    return this.seal(out);
  }

  private closet(f: Uint8Array): [ofs: number, bit: number][] | null {
    const c = this.L.clothes;
    const list = c?.items[this.trainer.gender];
    if (!c || !list) return null;
    return expand(list).map((id): [number, number] => [this.at[c.block] + ((id * c.step) >> 3), 1 << ((id * c.step) & 7)])
      .filter(([o, bit]) => !(f[o] & bit));
  }

  override hasClothes() {
    return this.closet(this.file) !== null;
  }

  override clothesLeft() {
    return this.allClothes ? 0 : this.closet(this.file)?.length ?? 0;
  }

  private seal(out: Uint8Array) {
    const L = this.L;
    if (L.signature) this.signature(out).fill(0);
    L.blocks.forEach((_, i) => w16le(out, this.crcAt(i), this.blockCrc(out, i)));
    if (L.signature) {
      const old = this.signature(this.file);
      const table = this.table(out);
      this.signature(out).set(verifyTable(old, table) ? old : signTable(table));
    }
    return out;
  }

  override salvage(m: Mon) {
    return m.raw ? salvageMon(this.codec, m.raw, m.rawParty) : null;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    const L = this.L;
    const work = (this.raw ??= this.file.slice());
    const names: Record<number, string> = { [L.items]: "Bag", [L.status]: "Trainer", [L.party]: "Party", [L.misc]: "Misc", [L.playTime]: "Play time", [L.boxNames]: "Box names", [L.boxes]: "Boxes" };
    return L.blocks.map((size, i) => ({ id: String(i), label: names[i] ?? `Block ${i}`, kind: `Block ${i}`, data: work.subarray(this.at[i], this.at[i] + size) }));
  }

  override packRaw() {
    return this.seal((this.raw ?? this.file).slice());
  }

  private defaults(): Record<string, number> {
    const x: Record<string, number> = {};
    for (const field of this.extraFields) if (field.kind !== "text") x[field.key] = 0;
    for (const key of MEMORY_KEYS) x[key] = 0;
    return x;
  }

  override get ownGame() {
    return this.version in this.L.titles ? this.version : +Object.keys(this.L.titles)[0];
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const st = this.at[this.L.status];
    const [country, region, console] = this.L.geo;
    m.species = 1;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender & 1;
    m.language = this.language || 2;
    m.nickname = this.defaultName(1, m.language);
    m.originGame = this.ownGame;
    m.level = 5;
    m.metLevel = 5;
    m.exp = this.data.exp[this.data.species[1]!.x][5];
    const now = new Date();
    m.metDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    m.ec = rand32();
    m.pid = rand32();
    if (isShiny67(m)) m.pid = (m.pid ^ 0x10000000) >>> 0;
    const iv = rand32();
    m.ivs = m.ivs.map((_, i) => (iv >>> (i * 5)) & 31);
    m.nature = rand32() % 25;
    m.statNature = m.nature;
    m.genderId = (m.pid & 0xff) >= this.data.species[1]!.g ? 0 : 1;
    m.friendship = 70;
    m.metLocation = this.party.find((p) => !p.bad && p.tid === t.tid && p.sid === t.sid && !p.isEgg)?.metLocation ?? 0;
    m.x = this.defaults();
    m.xs = { htName: "" };
    m.x.country = this.file[st + country];
    m.x.region = this.file[st + region];
    m.x.consoleRegion = this.file[st + console];
    this.setAbility(m, 1);
    this.setMove(m, 0, 33);
    placeEncounter(this, m, true);
    return m;
  }

  stats = (m: Mon) => statsOf(this.codec, m, this.info(m));
  gender = (m: Mon): Gender => (m.genderId === 0 ? "M" : m.genderId === 1 ? "F" : "-");
  isShiny = isShiny67;
  cleanText = (s: string, max: number) => sanitizeText(s, max);

  override defaultName(species: number, language = 2) {
    return this.cleanText(localName(language, species) ?? this.data.species[species]?.n ?? "", this.nickLen);
  }

  setShiny(m: Mon, shiny: boolean) {
    if (shiny === isShiny67(m)) return;
    const low = m.pid & 0xffff;
    m.pid = shiny ? (((m.tid ^ m.sid ^ low) << 16) | low) >>> 0 : (m.pid ^ 0x10000000) >>> 0;
    m.dirty = true;
  }

  override nature(m: Mon) {
    return m.nature;
  }

  override setNature(m: Mon, nature: number) {
    m.nature = nature;
    m.statNature = nature;
    m.dirty = true;
  }

  override canSetGender(m: Mon) {
    const g = this.info(m)?.g ?? 255;
    return g > 0 && g < 254;
  }

  override setGender(m: Mon, gender: Gender) {
    m.genderId = gender === "M" ? 0 : gender === "F" ? 1 : 2;
    m.dirty = true;
  }

  override abilityOptions(m: Mon): Option[] {
    const info = this.info(m);
    if (!info?.a || !info.ai) return [];
    const out: Option[] = [];
    info.ai.forEach((id, i) => {
      if (i > 0 && id === info.ai![0]) return;
      out.push([1 << i, i === 2 ? `${info.a![i]} (Hidden)` : info.a![i]]);
    });
    return out;
  }

  override abilityValue(m: Mon) {
    const ids = this.info(m)?.ai ?? [];
    const slot = m.abilityNum === 4 ? 2 : m.abilityNum === 2 ? 1 : 0;
    const options = this.abilityOptions(m);
    const pick = (i: number) => (options.some(([v]) => v === 1 << i) ? 1 << i : 1);
    if (ids[slot] === m.ability) return pick(slot);
    const other = ids.indexOf(m.ability);
    return other >= 0 ? pick(other) : -1;
  }

  override setAbility(m: Mon, value: number) {
    const ids = this.info(m)?.ai ?? [];
    const slot = value === 4 ? 2 : value === 2 ? 1 : 0;
    m.abilityNum = 1 << slot;
    m.ability = ids[slot] ?? m.ability;
    m.dirty = true;
  }

  override formOptions(m: Mon): Option[] {
    const base = this.data.species[m.species];
    if (!base?.f) return [];
    return base.f.map((f, i) => {
      const label = f.n.startsWith(`${base.n}-`) ? f.n.slice(base.n.length + 1) : "Normal";
      return [i, label];
    });
  }

  override setSpecies(m: Mon, species: number) {
    if (!this.data.species[species]) return;
    const slot = m.abilityNum;
    super.setSpecies(m, species);
    const options = this.abilityOptions(m);
    this.setAbility(m, options.some(([v]) => v === slot) ? slot : 1);
    this.fixup(m);
  }

  override fixup(m: Mon) {
    if (m.bad) return;
    const info = this.info(m);
    if (info) {
      if (info.g === 255) m.genderId = 2;
      else if (info.g === 254) m.genderId = 1;
      else if (info.g === 0) m.genderId = 0;
      else if (m.genderId > 1) m.genderId = 0;
      if (info.ai && !info.ai.includes(m.ability)) {
        const slot = m.abilityNum === 4 ? 2 : m.abilityNum === 2 ? 1 : 0;
        m.ability = info.ai[slot];
        if (m.abilityNum !== 1 << slot) m.abilityNum = 1 << slot;
      }
    }
    m.statNature = m.nature;
    if (this.gen === 7) m.markings = markingWord(m);
  }

  override exportMon(m: Mon) {
    if (m.bad) return null;
    if (m.raw && !m.dirty) return decrypt67(m.raw.subarray(0, BOX_SIZE));
    return encodePlain(this.codec, m);
  }

  override importMon(bytes: Uint8Array) {
    if (bytes.length !== BOX_SIZE && bytes.length !== PARTY_SIZE) return null;
    for (const candidate of [encrypt67(bytes), bytes]) {
      const m = decodeMon(this.codec, candidate.subarray(0, BOX_SIZE), false);
      if (m && !m.bad) {
        m.dirty = true;
        return m;
      }
    }
    return null;
  }
}

export { HYPER_KEYS, MARK_KEYS };
