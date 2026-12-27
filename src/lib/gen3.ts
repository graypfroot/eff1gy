import { clamp, isZero, rand32, u16le, u32le, w16le, w32le } from "./bytes";
import { DATA, levelForExp } from "./data";
import { newMon, PARTY, SaveFile, type Box, type Feature, type FieldSpec, type Gender, type Mon, type Option, type Pocket } from "./model";
import type { LiveLayout } from "./liveram";
import { readGen3, writeGen3 } from "./ribbons";
import { rollMethod1 } from "./rng";
import { placeEncounter } from "./encounters";
import { decodeText, encodeText, GBA, GBA_JP, sanitize, type Charset } from "./text";
import type { GameEvents, GameTime, RawBlock } from "./model";

const SECTOR = 0x1000;
const USED = 0xf80;
const SECTORS = 14;
const MAIN = SECTORS * SECTOR;
const BOX_SIZE = 80;
const PARTY_SIZE = 100;
const BOXES = 14;
const PER_BOX = 30;
const D = DATA[3];

const ORDERS = [
  "GAEM", "GAME", "GEAM", "GEMA", "GMAE", "GMEA", "AGEM", "AGME", "AEGM", "AEMG", "AMGE", "AMEG",
  "EGAM", "EGMA", "EAGM", "EAMG", "EMGA", "EMAG", "MGAE", "MGEA", "MAGE", "MAEG", "MEGA", "MEAG",
];

function crypt(src: Uint8Array, key: number) {
  const out = new Uint8Array(48);
  for (let i = 0; i < 48; i += 4) w32le(out, i, (u32le(src, i) ^ key) >>> 0);
  return out;
}

function unshuffle(raw: Uint8Array) {
  const pid = u32le(raw, 0);
  const dec = crypt(raw.subarray(32, 80), (pid ^ u32le(raw, 4)) >>> 0);
  const order = ORDERS[pid % 24];
  const plain = new Uint8Array(48);
  for (let i = 0; i < 4; i++) plain.set(dec.subarray(i * 12, i * 12 + 12), "GAEM".indexOf(order[i]) * 12);
  return plain;
}

const CONTEST = ["cool", "beauty", "cute", "smart", "tough", "sheen"];

export function shuffle(plain: Uint8Array, pid: number, otid: number) {
  const order = ORDERS[pid % 24];
  const mixed = new Uint8Array(48);
  for (let i = 0; i < 4; i++) {
    const src = "GAEM".indexOf(order[i]) * 12;
    mixed.set(plain.subarray(src, src + 12), i * 12);
  }
  return crypt(mixed, (pid ^ otid) >>> 0);
}

function sum16(plain: Uint8Array) {
  let s = 0;
  for (let i = 0; i < 48; i += 2) s = (s + u16le(plain, i)) & 0xffff;
  return s;
}

export function decode3(bytes: Uint8Array, party: boolean): Mon | null {
  if (isZero(bytes.subarray(0, BOX_SIZE))) return null;
  const raw = bytes.slice(0, party ? PARTY_SIZE : BOX_SIZE);
  const m = newMon();
  m.raw = raw;
  m.rawParty = party;
  m.dirty = false;

  const plain = unshuffle(raw);
  const internal = u16le(plain, 0);
  const species = D.toNational.get(internal);
  const flags = raw[0x13];
  if (sum16(plain) !== u16le(raw, 0x1c) || !species || (flags & 1) !== 0 || (flags & 2) === 0) {
    m.bad = true;
    return m;
  }

  m.pid = u32le(raw, 0);
  m.tid = u16le(raw, 4);
  m.sid = u16le(raw, 6);
  m.language = raw[0x12];
  const cs = m.language === 1 ? GBA_JP : GBA;
  m.nickname = decodeText(cs, raw, 8, 10);
  m.otName = decodeText(cs, raw, 0x14, 7);
  m.markings = raw[0x1b];

  m.species = species;
  m.item = u16le(plain, 2);
  m.exp = u32le(plain, 4);
  m.friendship = plain[9];
  for (let i = 0; i < 4; i++) {
    m.ppUps[i] = (plain[8] >> (i * 2)) & 3;
    m.moves[i] = u16le(plain, 12 + i * 2);
    m.pp[i] = plain[20 + i];
  }
  for (let i = 0; i < 6; i++) m.evs[i] = plain[24 + i];
  CONTEST.forEach((key, i) => { if (plain[30 + i]) m.x[key] = plain[30 + i]; });
  m.pokerus = plain[36];
  m.metLocation = plain[37];
  const origins = u16le(plain, 38);
  m.metLevel = origins & 0x7f;
  m.originGame = (origins >> 7) & 0xf;
  m.ball = (origins >> 11) & 0xf;
  m.otGender = origins >> 15;
  const iv = u32le(plain, 40);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.abilityNum = iv >>> 31;
  const rib = u32le(plain, 44);
  m.ribbons = readGen3(rib);
  m.fateful = rib >>> 31 === 1;
  m.nature = m.pid % 25;

  m.level = levelForExp(D, species, m.exp);
  if (party) {
    m.status = u32le(raw, 0x50);
    const hp = u16le(raw, 0x56);
    m.hp = hp === u16le(raw, 0x58) ? -1 : hp;
  }
  return m;
}

function encodeCore(m: Mon): Uint8Array {
  const out = new Uint8Array(BOX_SIZE);
  let plain = new Uint8Array(48);
  if (m.raw) {
    out.set(m.raw.subarray(0, 32));
    plain = unshuffle(m.raw);
  } else {
    out.set(encodeText(GBA, "", 10), 8);
    out.set(encodeText(GBA, "", 7), 0x14);
  }
  const otid = (m.tid | (m.sid << 16)) >>> 0;
  w32le(out, 0, m.pid);
  w32le(out, 4, otid);
  const jp = m.language === 1;
  const cs = jp ? GBA_JP : GBA;
  if (!m.raw || decodeText(cs, m.raw, 8, 10) !== m.nickname) out.set(encodeText(cs, m.nickname, 10, jp ? 5 : 10), 8);
  if (!m.raw || decodeText(cs, m.raw, 0x14, 7) !== m.otName) out.set(encodeText(cs, m.otName, 7, jp ? 5 : 7), 0x14);
  out[0x12] = m.language;
  out[0x13] |= 2;
  out[0x1b] = m.markings;

  w16le(plain, 0, D.toInternal.get(m.species) ?? 0);
  w16le(plain, 2, m.item);
  w32le(plain, 4, m.exp);
  plain[8] = m.ppUps.reduce((a, u, i) => a | ((u & 3) << (i * 2)), 0);
  plain[9] = m.friendship;
  for (let i = 0; i < 4; i++) {
    w16le(plain, 12 + i * 2, m.moves[i]);
    plain[20 + i] = m.pp[i];
  }
  for (let i = 0; i < 6; i++) plain[24 + i] = m.evs[i];
  CONTEST.forEach((key, i) => { if (m.x[key] !== undefined) plain[30 + i] = m.x[key]; });
  plain[36] = m.pokerus;
  plain[37] = m.metLocation;
  w16le(plain, 38, (m.metLevel & 0x7f) | ((m.originGame & 0xf) << 7) | ((m.ball & 0xf) << 11) | ((m.otGender & 1) << 15));
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  iv |= (m.isEgg ? 1 : 0) << 30;
  iv = (iv | ((m.abilityNum & 1) << 31)) >>> 0;
  w32le(plain, 40, iv);
  w32le(plain, 44, ((writeGen3(u32le(plain, 44), m.ribbons) & 0x7fffffff) | (m.fateful ? 0x80000000 : 0)) >>> 0);

  w16le(out, 0x1c, sum16(plain));
  out.set(shuffle(plain, m.pid, otid), 32);
  return out;
}

export function stats3(m: Mon): number[] {
  const info = D.species[m.species];
  if (!info) return [0, 0, 0, 0, 0, 0];
  const nature = m.pid % 25;
  const up = Math.floor(nature / 5);
  const down = nature % 5;
  return info.s.map((base, i) => {
    const core = Math.floor(((2 * base + m.ivs[i] + Math.floor(m.evs[i] / 4)) * m.level) / 100);
    if (i === 0) return m.species === 292 ? 1 : core + m.level + 10;
    let v = core + 5;
    if (up !== down) {
      if (i - 1 === up) v = Math.floor((v * 110) / 100);
      if (i - 1 === down) v = Math.floor((v * 90) / 100);
    }
    return v;
  });
}

export function pack3(m: Mon, party: boolean): Uint8Array {
  if (m.raw && (m.bad || !m.dirty) && m.rawParty === party) return m.raw;
  const core = m.raw && (m.bad || !m.dirty) ? m.raw.subarray(0, BOX_SIZE) : encodeCore(m);
  if (!party) return core.slice(0, BOX_SIZE);
  const out = new Uint8Array(PARTY_SIZE);
  out.set(core);
  const s = stats3(m);
  w32le(out, 0x50, m.status);
  out[0x54] = m.level;
  out[0x55] = m.raw && m.rawParty ? m.raw[0x55] : 0xff;
  w16le(out, 0x56, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
  for (let i = 0; i < 6; i++) w16le(out, 0x58 + i * 2, s[i]);
  return out;
}

export function gender3(m: Mon): Gender {
  const t = D.species[m.species]?.g ?? 255;
  if (t === 255) return "-";
  if (t === 254) return "F";
  if (t === 0) return "M";
  return (m.pid & 0xff) >= t ? "M" : "F";
}

export const shiny3 = (m: Mon) => ((m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 8;

export function rollPid(m: Mon, want: { nature?: number; gender?: Gender; shiny?: boolean }): number {
  const info = D.species[m.species];
  const t = info?.g ?? 255;
  const nature = want.nature ?? m.pid % 25;
  const gender = want.gender ?? gender3(m);
  const shiny = want.shiny ?? shiny3(m);
  const fixedGender = t === 255 || t === 254 || t === 0;
  const parity = (info?.a?.length ?? 1) > 1 ? m.abilityNum : -1;
  for (let n = 0; n < 2_000_000; n++) {
    let pid = rand32();
    if (shiny) {
      const lo = pid & 0xffff;
      pid = ((((m.tid ^ m.sid ^ lo ^ (pid >>> 29)) & 0xffff) << 16) | lo) >>> 0;
    }
    if (pid % 25 !== nature) continue;
    if (parity >= 0 && (pid & 1) !== parity) continue;
    if (!fixedGender && ((pid & 0xff) >= t ? "M" : "F") !== gender) continue;
    if (!shiny && ((m.tid ^ m.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8) continue;
    return pid;
  }
  return m.pid;
}

type Kind = "RS" | "E" | "FRLG";

interface Layout {
  game: string;
  keyOfs: number;
  party: number;
  money: number;
  bag: number;
  pockets: [name: string, ofs: number, count: number, maxQty: number][];
  seen: [number, number];
  maxItem: number;
  origin: number;
}

const LAYOUT: Record<Kind, Layout> = {
  RS: {
    game: "Ruby / Sapphire", seen: [0x938, 0x3a8c], keyOfs: -1, party: 0x238, money: 0x490, bag: 0x498, maxItem: 348, origin: 2,
    pockets: [["Items", 0x0c8, 20, 99], ["Key Items", 0x118, 20, 1], ["Balls", 0x168, 16, 99],
      ["TMs & HMs", 0x1a8, 64, 99], ["Berries", 0x2a8, 46, 999], ["PC", 0x000, 50, 999]],
  },
  E: {
    game: "Emerald", seen: [0x988, 0x3b24], keyOfs: 0xac, party: 0x238, money: 0x490, bag: 0x498, maxItem: 376, origin: 3,
    pockets: [["Items", 0x0c8, 30, 99], ["Key Items", 0x140, 30, 1], ["Balls", 0x1b8, 16, 99],
      ["TMs & HMs", 0x1f8, 64, 99], ["Berries", 0x2f8, 46, 999], ["PC", 0x000, 50, 999]],
  },
  FRLG: {
    game: "FireRed / LeafGreen", seen: [0x5f8, 0x3a18], keyOfs: 0xf20, party: 0x038, money: 0x290, bag: 0x298, maxItem: 374, origin: 4,
    pockets: [["Items", 0x078, 42, 999], ["Key Items", 0x120, 30, 1], ["Balls", 0x198, 13, 999],
      ["TMs & HMs", 0x1cc, 58, 999], ["Berries", 0x2b4, 43, 999], ["PC", 0x000, 30, 999]],
  },
};

function pocketOf(id: number) {
  if (id >= 1 && id <= 12) return "Balls";
  if (id >= 133 && id <= 175) return "Berries";
  if (id >= 289 && id <= 346) return "TMs & HMs";
  if ((id >= 259 && id <= 288) || id >= 349) return "Key Items";
  return "Items";
}

const SIG = 0x08012025;

// the game only sums the bytes its data uses in each section, the rest is padding
const SPANS: Record<Kind, number[]> = {
  RS: [0x890, USED, USED, USED, 0xc40, ...Array<number>(8).fill(USED), 0x7d0],
  E: [0xf2c, USED, USED, USED, 0xf08, ...Array<number>(8).fill(USED), 0x7d0],
  FRLG: [0xf24, USED, USED, USED, 0xee8, ...Array<number>(8).fill(USED), 0x7d0],
};

export function checksum3(sector: Uint8Array, size = USED) {
  let s = 0;
  for (let i = 0; i < size; i += 4) s = (s + u32le(sector, i)) >>> 0;
  return ((s >>> 16) + (s & 0xffff)) & 0xffff;
}

const kindOf = (small: Uint8Array): Kind => {
  const code = u32le(small, 0xac);
  return code === 1 ? "FRLG" : code === 0 || isZero(small.subarray(0x890, 0xf2c)) ? "RS" : "E";
};

// if the stored sum only fits another game's size, the guess was off, so use that one
function span(sector: Uint8Array, kind: Kind) {
  const id = u16le(sector, 0xff4);
  const own = SPANS[kind][id];
  const sum = u16le(sector, 0xff6);
  if (checksum3(sector, own) === sum) return own;
  return [SPANS.RS[id], SPANS.FRLG[id], SPANS.E[id]].find((n) => checksum3(sector, n) === sum) ?? own;
}

// some tools never sign anything, so a slot with no signatures at all only gets its checksums checked
const valid = (sector: Uint8Array, kind: Kind, signed: boolean) =>
  u16le(sector, 0xff4) < SECTORS && (!signed || u32le(sector, 0xff8) === SIG) && checksum3(sector, span(sector, kind)) === u16le(sector, 0xff6);

function slotPresent(file: Uint8Array, slot: number) {
  if (file.length < (slot + 1) * MAIN) return false;
  let seen = 0;
  for (let i = 0; i < SECTORS; i++) {
    const id = u16le(file, slot * MAIN + i * SECTOR + 0xff4);
    if (id >= SECTORS) return false;
    seen |= 1 << id;
  }
  return seen === 0x3fff;
}

function slotKind(file: Uint8Array, slot: number) {
  for (let i = 0; i < SECTORS; i++) {
    const ofs = slot * MAIN + i * SECTOR;
    if (u16le(file, ofs + 0xff4) === 0) return kindOf(file.subarray(ofs, ofs + USED));
  }
  return "E";
}

// like the game: a slot only counts if every section has its signature and a matching checksum
function slotValid(file: Uint8Array, slot: number) {
  if (!slotPresent(file, slot)) return false;
  const kind = slotKind(file, slot);
  const signed = newest(file, slot) !== null;
  for (let i = 0; i < SECTORS; i++) {
    const ofs = slot * MAIN + i * SECTOR;
    if (!valid(file.subarray(ofs, ofs + SECTOR), kind, signed)) return false;
  }
  return true;
}

function counter(file: Uint8Array, slot: number) {
  for (let i = 0; i < SECTORS; i++) {
    const ofs = slot * MAIN + i * SECTOR;
    if (u16le(file, ofs + 0xff4) === 0) return u32le(file, ofs + 0xffc);
  }
  return 0;
}

// the counter most of a slot's sections agree on
function usual(file: Uint8Array, slot: number) {
  const seen = new Map<number, number>();
  for (let i = 0; i < SECTORS; i++) {
    const c = u32le(file, slot * MAIN + i * SECTOR + 0xffc);
    seen.set(c, (seen.get(c) ?? 0) + 1);
  }
  return [...seen].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

const later = (a: number, b: number) =>
  a === 0xffffffff ? b === 0xfffffffe : b === 0xffffffff ? a !== 0xfffffffe : a > b;

// newest counter on any signed section, even in a slot that's broken
function newest(file: Uint8Array, slot: number) {
  let top: number | null = null;
  for (let i = 0; i < SECTORS && file.length >= (slot + 1) * MAIN; i++) {
    const ofs = slot * MAIN + i * SECTOR;
    const c = u32le(file, ofs + 0xffc);
    if (u32le(file, ofs + 0xff8) === SIG && (top === null || later(c, top))) top = c;
  }
  return top;
}

function activeSlot(file: Uint8Array) {
  const good = [0, 1].filter((s) => slotValid(file, s));
  const slots = good.length ? good : [0, 1].filter((s) => slotPresent(file, s));
  if (slots.length < 2) return slots.length ? slots[0] : -1;
  return later(counter(file, 1), counter(file, 0)) ? 1 : 0;
}

export const isGen3 = (file: Uint8Array) =>
  file.length >= 0x10000 && file.length <= 0x20000 + 0x400 && activeSlot(file) >= 0;

export class SaveGen3 extends SaveFile {
  override extraFields = CONTEST.map((key): FieldSpec => ({ key, label: key[0].toUpperCase() + key.slice(1), tab: "Stats", kind: "num", max: 255 }));
  readonly gen = 3;
  readonly data = D;
  readonly nickLen: number = 10;
  readonly otLen: number = 7;
  readonly boxNameLen = 8;
  readonly maxMoney = 999999;
  readonly maxCoins = 9999;
  readonly features: ReadonlySet<Feature> = new Set<Feature>(["ribbons", "item", "friendship", "pokerus", "pid", "sid",
    "trainerGender", "coins", "met", "egg", "otGender", "language", "origin", "ball", "markings"]);
  override readonly monExt = "pk3";
  readonly kind: Kind;
  readonly game: string;

  private file: Uint8Array;
  private slot: number;
  private cs: Charset = GBA;
  private small = new Uint8Array(USED);
  private large = new Uint8Array(USED * 4);
  private storage = new Uint8Array(USED * 9);
  private spans: number[] = [];
  private L: Layout;
  private key = 0;
  private loaded!: { name: string; party: Mon[]; boxes: (Mon | null)[][]; boxNames: string[]; pockets: string[] };

  constructor(file: Uint8Array) {
    super();
    this.file = file.slice();
    this.slot = activeSlot(file);
    if (this.slot < 0) throw new Error("Not a Generation 3 save");

    for (let i = 0; i < SECTORS; i++) {
      const ofs = this.slot * MAIN + i * SECTOR;
      this.chunk(u16le(file, ofs + 0xff4)).set(file.subarray(ofs, ofs + USED));
    }

    this.kind = kindOf(this.small);
    const saved = usual(file, this.slot);
    const signed = newest(file, this.slot) !== null;
    for (let i = 0; i < SECTORS; i++) {
      const ofs = this.slot * MAIN + i * SECTOR;
      const sector = file.subarray(ofs, ofs + SECTOR);
      const id = u16le(sector, 0xff4);
      this.spans[id] = span(sector, this.kind);
      this.checks[id] = { name: `Sector ${id}`, ok: valid(sector, this.kind, signed) && u32le(sector, 0xffc) === saved };
    }
    // the game skips a newer slot that's broken, so this is older than the last save
    const other = newest(file, 1 - this.slot);
    if (other !== null && later(other, saved)) this.checks.push({ name: "Newer save", ok: false });
    this.L = LAYOUT[this.kind];
    this.game = this.L.game;
    if (this.L.keyOfs >= 0) this.key = u32le(this.small, this.L.keyOfs);

    const s = this.small;
    const lg = this.large;
    this.trainer = {
      name: "",
      gender: s[8],
      tid: u16le(s, 0xa),
      sid: u16le(s, 0xc),
      hours: u16le(s, 0xe),
      minutes: s[0x10],
      seconds: s[0x11],
      money: (u32le(lg, this.L.money) ^ this.key) >>> 0,
      coins: u16le(lg, this.L.money + 4) ^ (this.key & 0xffff),
    };

    const count = Math.min(6, lg[this.L.party - 4]);
    for (let i = 0; i < count; i++) {
      const ofs = this.L.party + i * PARTY_SIZE;
      const m = decode3(lg.subarray(ofs, ofs + PARTY_SIZE), true);
      if (m) this.party.push(m);
    }

    const st = this.storage;
    this.currentBox = clamp(st[0], 0, BOXES - 1);
    for (let b = 0; b < BOXES; b++) {
      const box: Box = { name: "", slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const ofs = 4 + (b * PER_BOX + i) * BOX_SIZE;
        box.slots.push(decode3(st.subarray(ofs, ofs + BOX_SIZE), false));
      }
      this.boxes.push(box);
    }

    const own = [...this.party, ...this.boxes.flatMap((b) => b.slots)]
      .filter((m): m is Mon => !!m && !m.bad && m.tid === this.trainer.tid && m.sid === this.trainer.sid);
    const nameBytes = [...s.subarray(0, 7)];
    const end = nameBytes.indexOf(0xff);
    const kana = nameBytes.slice(0, end < 0 ? 7 : end);
    const jp = own.length ? own.filter((m) => m.language === 1).length * 2 > own.length : kana.length > 0 && kana.every((b) => b >= 1 && b <= 0xa0);
    if (jp) {
      this.cs = GBA_JP;
      this.nickLen = 5;
      this.otLen = 5;
    }
    this.trainer.name = decodeText(this.cs, s, 0, 7);
    this.boxes.forEach((box, b) => (box.name = decodeText(this.cs, st, 0x8344 + b * 9, 8)));

    const names = [...D.items.keys()].filter((id) => id <= this.L.maxItem).sort((a, b) => a - b);
    for (const [name, ofs, n, maxQty] of this.L.pockets) {
      const pc = name === "PC";
      const pocket: Pocket = { name, maxQty, slots: [], items: pc ? names : names.filter((id) => pocketOf(id) === name) };
      for (let i = 0; i < n; i++) {
        const o = this.L.bag + ofs + i * 4;
        const item = u16le(lg, o);
        pocket.slots.push({ item, qty: item ? u16le(lg, o + 2) ^ (pc ? 0 : this.key & 0xffff) : 0 });
      }
      this.pockets.push(pocket);
    }

    this.lists = {
      balls: [...D.items].filter(([id]) => id >= 1 && id <= 12),
      games: [[1, "Sapphire"], [2, "Ruby"], [3, "Emerald"], [4, "FireRed"], [5, "LeafGreen"], [15, "Colosseum / XD"]],
      languages: [[1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"]],
      locations: [...D.locations].sort((a, b) => a[0] - b[0]),
    };

    this.remember();
  }

  // what the buffers hold, so export only touches what changed
  private remember() {
    this.loaded = {
      name: this.trainer.name,
      party: [...this.party],
      boxes: this.boxes.map((b) => [...b.slots]),
      boxNames: this.boxes.map((b) => b.name),
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
    };
  }

  private chunk(id: number) {
    if (id >= 5) return this.storage.subarray((id - 5) * USED, (id - 4) * USED);
    if (id >= 1) return this.large.subarray((id - 1) * USED, id * USED);
    return this.small;
  }

  // export only borrows the buffers, so a preview can't change what undo or the next save starts from
  export(): Uint8Array {
    const bufs = [this.small, this.large, this.storage];
    const kept = bufs.map((b) => b.slice());
    try {
      return this.build();
    } finally {
      bufs.forEach((b, i) => b.set(kept[i]));
    }
  }

  private build(): Uint8Array {
    const s = this.small;
    const lg = this.large;
    const st = this.storage;
    const t = this.trainer;

    if (t.name !== this.loaded.name) s.set(encodeText(this.cs, t.name, 8, this.otLen), 0);
    s[8] = t.gender;
    w16le(s, 0xa, t.tid);
    w16le(s, 0xc, t.sid);
    w16le(s, 0xe, t.hours);
    s[0x10] = t.minutes;
    s[0x11] = t.seconds;
    w32le(lg, this.L.money, (t.money ^ this.key) >>> 0);
    w16le(lg, this.L.money + 4, t.coins ^ (this.key & 0xffff));

    const old = new Set<Mon | null>([...this.loaded.party, ...this.loaded.boxes.flat()]);
    for (const [m] of this.all()) {
      if (m.bad || m.isEgg || (!m.dirty && old.has(m))) continue;
      const bit = m.species - 1;
      const seen = (s[0x5c + (bit >> 3)] >> (bit & 7)) & 1;
      if (!seen && m.species === 201) w32le(s, 0x1c, m.pid);
      if (!seen && m.species === 327) w32le(s, 0x20, m.pid);
      for (const [buf, ofs] of [[s, 0x28], [s, 0x5c], [lg, this.L.seen[0]], [lg, this.L.seen[1]]] as const) {
        buf[ofs + (bit >> 3)] |= 1 << (bit & 7);
      }
    }

    const partySame = this.party.length === this.loaded.party.length &&
      this.party.every((m, i) => m === this.loaded.party[i] && !m.dirty);
    if (!partySame) {
      lg[this.L.party - 4] = this.party.length;
      for (let i = 0; i < 6; i++) {
        const ofs = this.L.party + i * PARTY_SIZE;
        lg.fill(0, ofs, ofs + PARTY_SIZE);
        if (this.party[i]) lg.set(pack3(this.party[i], true), ofs);
      }
    }

    st[0] = this.currentBox;
    this.boxes.forEach((box, b) => {
      if (box.name !== this.loaded.boxNames[b]) st.set(encodeText(this.cs, box.name, 9, 8), 0x8344 + b * 9);
    });
    this.packBoxes();

    this.pockets.forEach((pocket, p) => {
      if (JSON.stringify(pocket.slots) === this.loaded.pockets[p]) return;
      const [name, ofs] = this.L.pockets[p];
      const k = name === "PC" ? 0 : this.key & 0xffff;
      const filled = pocket.slots.filter((x) => x.item && x.qty);
      pocket.slots.forEach((_, i) => {
        const o = this.L.bag + ofs + i * 4;
        w16le(lg, o, filled[i]?.item ?? 0);
        const hm = (filled[i]?.item ?? 0) >= 339 && (filled[i]?.item ?? 0) <= 346;
        w16le(lg, o + 2, (hm ? 1 : filled[i]?.qty ?? 0) ^ k);
      });
    });

    return this.seal();
  }

  private packBoxes(st = this.storage) {
    this.boxes.forEach((box, b) => {
      box.slots.forEach((m, i) => {
        if (m === this.loaded.boxes[b][i] && !m?.dirty) return;
        const ofs = 4 + (b * PER_BOX + i) * BOX_SIZE;
        st.fill(0, ofs, ofs + BOX_SIZE);
        if (m) st.set(pack3(m, false), ofs);
      });
    });
    return st.subarray(4, 4 + BOXES * PER_BOX * BOX_SIZE);
  }

  liveLayout(): LiveLayout {
    return { stride: BOX_SIZE, end: BOX_SIZE, slots: BOXES * PER_BOX };
  }

  liveBoxes(): Uint8Array {
    return this.packBoxes(this.storage.slice()).slice();
  }

  liveLoad(bytes: Uint8Array) {
    this.storage.set(bytes.subarray(0, BOXES * PER_BOX * BOX_SIZE), 4);
    this.boxes.forEach((box, b) => {
      box.slots = box.slots.map((_, i) => {
        const ofs = 4 + (b * PER_BOX + i) * BOX_SIZE;
        return decode3(this.storage.subarray(ofs, ofs + BOX_SIZE), false);
      });
    });
    this.loaded.boxes = this.boxes.map((b) => [...b.slots]);
  }

  private seal() {
    const out = this.file.slice();
    for (let i = 0; i < SECTORS; i++) {
      const ofs = this.slot * MAIN + i * SECTOR;
      const sector = out.subarray(ofs, ofs + SECTOR);
      const id = u16le(sector, 0xff4);
      sector.set(this.chunk(id));
      w16le(sector, 0xff6, checksum3(sector, this.spans[id]));
    }
    return out;
  }

  override rawBlocks(): RawBlock[] {
    return [
      { id: "small", label: "Trainer", kind: "Section 0", data: this.small },
      { id: "large", label: "Game", kind: "Sections 1-4", data: this.large },
      { id: "storage", label: "PC storage", kind: "Sections 5-13", data: this.storage },
    ];
  }

  override packRaw() {
    return this.seal();
  }

  override salvage(m: Mon) {
    return m.raw ? salvage3(m.raw, m.rawParty) : null;
  }

  override hasEvents() {
    return true;
  }

  // the event editor writes straight into these
  override sideState(prev?: unknown) {
    const was = prev as Uint8Array[] | undefined;
    const now = [this.small, this.large];
    const kept = was && now.every((b, i) => b.every((v, j) => v === was[i][j]));
    return kept ? was : now.map((b) => b.slice());
  }

  override setSideState(state: unknown) {
    const [s, lg] = state as Uint8Array[];
    this.small.set(s);
    this.large.set(lg);
  }

  override async events(): Promise<GameEvents> {
    const all = (await import("../data/gen3-flags.json")).default as unknown as Record<string, { flagsAt: number; varsAt: number; roamerAt: number; clockAt: number; berryAt: number; flags: [number, string][]; vars: [number, string][] }>;
    const d = all[{ RS: "rs", E: "e", FRLG: "frlg" }[this.kind]];
    const lg = this.large;
    const sm = this.small;
    const r = d.roamerAt;
    const t = this.trainer;
    const shinyPid = (pid: number) => ((t.tid ^ t.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8;
    const time = (base: Uint8Array, at: number) => ({
      get: () => ({ days: (base[at] | (base[at + 1] << 8)) << 16 >> 16, hours: base[at + 2] << 24 >> 24, minutes: base[at + 3] << 24 >> 24, seconds: base[at + 4] << 24 >> 24 }),
      set: (v: GameTime) => {
        w16le(base, at, v.days & 0xffff);
        base[at + 2] = v.hours & 0xff;
        base[at + 3] = v.minutes & 0xff;
        base[at + 4] = v.seconds & 0xff;
      },
    });
    return {
      flags: d.flags.map(([id, name]) => ({ id, name })),
      vars: d.vars.map(([id, name]) => ({ id, name })),
      flag: (id) => ((lg[d.flagsAt + (id >> 3)] >> (id & 7)) & 1) === 1,
      setFlag: (id, on) => {
        const at = d.flagsAt + (id >> 3);
        lg[at] = on ? lg[at] | (1 << (id & 7)) : lg[at] & ~(1 << (id & 7));
      },
      getVar: (id) => u16le(lg, d.varsAt + id * 2),
      setVar: (id, v) => w16le(lg, d.varsAt + id * 2, Math.max(0, Math.min(0xffff, v))),
      roamer: {
        get: () => ({ species: D.toNational.get(u16le(lg, r + 8)) ?? 0, level: lg[r + 0xc], hp: u16le(lg, r + 0xa), active: lg[r + 0x13] !== 0, shiny: shinyPid(u32le(lg, r + 4)) }),
        set: (v) => {
          w16le(lg, r + 8, D.toInternal.get(v.species) ?? 0);
          lg[r + 0xc] = Math.max(1, Math.min(100, v.level));
          w16le(lg, r + 0xa, Math.max(0, Math.min(0xffff, v.hp)));
          lg[r + 0x13] = v.active ? 1 : 0;
          const pid = u32le(lg, r + 4);
          if (v.shiny !== shinyPid(pid)) {
            const low = pid & 0xffff;
            const high = v.shiny ? (t.tid ^ t.sid ^ low) & 0xffff : ((pid >>> 16) ^ 0x8000) & 0xffff;
            w32le(lg, r + 4, ((high << 16) | low) >>> 0);
          }
        },
      },
      clocks: this.kind === "FRLG" ? [] : [{ name: "Clock offset", ...time(sm, d.clockAt) }, { name: "Berries last grew", ...time(sm, d.berryAt) }],
    };
  }

  private get mine() {
    return this.party.find((p) => !p.bad && p.tid === this.trainer.tid && p.sid === this.trainer.sid);
  }

  override get ownGame() {
    return this.mine?.originGame ?? this.L.origin;
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const mine = this.mine;
    m.species = 1;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender;
    m.language = mine?.language ?? this.party.find((p) => !p.bad)?.language ?? 2;
    m.nickname = this.defaultName(1, m.language);
    m.originGame = this.ownGame;
    m.level = 5;
    m.metLevel = 5;
    m.exp = D.exp[D.species[1]!.x][5];
    const fresh = rollMethod1(() => true, rand32())!;
    m.pid = fresh.pid;
    m.ivs = fresh.ivs;
    this.setMove(m, 0, 33);
    placeEncounter(this, m, true);
    return m;
  }

  stats = stats3;
  gender = gender3;
  isShiny = shiny3;

  override nature(m: Mon) {
    return m.pid % 25;
  }

  override fixup(m: Mon) {
    m.nature = m.pid % 25;
  }

  override setNature(m: Mon, nature: number) {
    m.pid = rollPid(m, { nature });
    m.dirty = true;
  }

  override canSetGender(m: Mon) {
    const t = D.species[m.species]?.g ?? 255;
    return t > 0 && t < 254;
  }

  override abilityOptions(m: Mon): Option[] {
    return (D.species[m.species]?.a ?? []).map((name, i) => [i, name]);
  }

  override abilityValue(m: Mon) {
    return Math.min(m.abilityNum, (D.species[m.species]?.a?.length ?? 1) - 1);
  }

  override setAbility(m: Mon, value: number) {
    m.abilityNum = value;
    m.dirty = true;
  }

  override exportMon(m: Mon) {
    const out = pack3(m, false).slice();
    out.set(unshuffle(out), 32);
    return out;
  }

  override importMon(bytes: Uint8Array) {
    if (bytes.length !== BOX_SIZE && bytes.length !== PARTY_SIZE) return null;
    const plainFile = bytes.slice(0, BOX_SIZE);
    plainFile.set(shuffle(bytes.subarray(32, 80), u32le(bytes, 0), u32le(bytes, 4)), 32);
    for (const candidate of [plainFile, bytes.slice(0, BOX_SIZE)]) {
      const m = decode3(candidate, false);
      if (m && !m.bad) {
        m.dirty = true;
        return m;
      }
    }
    return null;
  }

  override setGender(m: Mon, gender: Gender) {
    m.pid = rollPid(m, { gender });
    m.dirty = true;
  }

  setShiny(m: Mon, shiny: boolean) {
    m.pid = rollPid(m, { shiny });
    m.dirty = true;
  }

  cleanText = (s: string, max: number) => sanitize(this.cs, s, max);
}

export { PARTY };

export function salvage3(raw: Uint8Array, party: boolean): Mon | null {
  const fixed = raw.slice();
  w16le(fixed, 0x1c, sum16(unshuffle(fixed)));
  fixed[0x13] = (fixed[0x13] & ~1) | 2;
  const m = decode3(fixed, party);
  return m && !m.bad ? m : null;
}

export function rebuild3(file: Uint8Array): { file: Uint8Array; mixed: boolean; sums: number; older: boolean } | null {
  if (file.length < MAIN) return null;
  const slots = file.length >= 2 * MAIN ? 2 : 1;
  const zero = [...Array(slots * SECTORS).keys()].map((n) => n * SECTOR).find((o) => u16le(file, o + 0xff4) === 0 && u32le(file, o + 0xff8) === SIG);
  const kind = zero === undefined ? "E" : kindOf(file.subarray(zero, zero + USED));
  type Copy = { ofs: number; ok: boolean; sig: boolean; count: number; odd: boolean; size: number };
  const best: (Copy | null)[] = Array(SECTORS).fill(null);
  for (let s = 0; s < slots; s++) {
    for (let i = 0; i < SECTORS; i++) {
      const ofs = s * MAIN + i * SECTOR;
      const sec = file.subarray(ofs, ofs + SECTOR);
      const id = u16le(sec, 0xff4);
      if (id >= SECTORS) continue;
      const size = span(sec, kind);
      const count = u32le(sec, 0xffc);
      const c = { ofs, ok: checksum3(sec, size) === u16le(sec, 0xff6), sig: u32le(sec, 0xff8) === SIG, count, odd: count !== usual(file, s), size };
      const b = best[id];
      const score = (x: typeof c) => (x.ok ? 2 : 0) + (x.sig ? 1 : 0);
      if (!b || score(c) > score(b) || (score(c) === score(b) && c.count > b.count && c.count !== 0xffffffff)) best[id] = c;
    }
  }
  if (best.some((b) => !b)) return null;
  const chosen = best as Copy[];
  const top = Math.max(...chosen.map((b) => (b.count === 0xffffffff ? 0 : b.count)));
  const out = file.slice();
  for (let s = 0; s < slots; s++) {
    for (let i = 0; i < SECTORS; i++) {
      const ofs = s * MAIN + i * SECTOR;
      out.set(file.subarray(chosen[i].ofs, chosen[i].ofs + SECTOR), ofs);
      const sec = out.subarray(ofs, ofs + SECTOR);
      w16le(sec, 0xff4, i);
      w32le(sec, 0xff8, SIG);
      w32le(sec, 0xffc, s === 0 ? top + 1 : top);
      w16le(sec, 0xff6, checksum3(sec, chosen[i].size));
    }
  }
  const from = new Set(chosen.map((b) => Math.floor(b.ofs / MAIN)));
  const latest = [0, 1].slice(0, slots).map((s) => newest(file, s)).reduce<number | null>((a, c) => (c !== null && (a === null || later(c, a)) ? c : a), null);
  return {
    file: out,
    mixed: from.size > 1,
    sums: chosen.filter((b) => !b.ok || !b.sig || b.odd).length,
    older: latest !== null && chosen.some((b) => later(latest, b.count)),
  };
}
