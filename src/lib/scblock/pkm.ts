import { u16le, u32le, w16le, w32le } from "../bytes";
import { levelForExp, type GenData, type SpeciesInfo } from "../data";
import { newMon, type FieldSpec, type Mon, type Option } from "../model";
import { readModern, writeModern } from "../ribbons";
import { toInternal9, toNational9 } from "./species9";

export interface PkLayout {
  ext: string;
  blockSize: number;
  stored: number;
  party: number;
  genderShift: number;
  internal: boolean;
  height: number;
  weight: number;
  scale: number;
  nick: number;
  moves: number;
  pp: number;
  ppUps: number;
  relearn: number;
  hpCur: number;
  iv: number;
  status: number;
  htName: number;
  htGender: number;
  handler: number;
  htFriend: number;
  version: number;
  language: number;
  otName: number;
  otFriend: number;
  eggDate: number;
  metDate: number;
  eggLoc: number;
  metLoc: number;
  ball: number;
  metLevel: number;
  hyper: number;
  affixed: number;
  fields: FieldSpec[];
  read: (d: Uint8Array, m: Mon) => void;
  write: (d: Uint8Array, m: Mon) => void;
  init: (m: Mon, info: SpeciesInfo | null) => void;
  stats: (m: Mon, info: SpeciesInfo | null) => number[];
}

const POSITION = [
  0, 1, 2, 3,  0, 1, 3, 2,  0, 2, 1, 3,  0, 3, 1, 2,  0, 2, 3, 1,  0, 3, 2, 1,
  1, 0, 2, 3,  1, 0, 3, 2,  2, 0, 1, 3,  3, 0, 1, 2,  2, 0, 3, 1,  3, 0, 2, 1,
  1, 2, 0, 3,  1, 3, 0, 2,  2, 1, 0, 3,  3, 1, 0, 2,  2, 3, 0, 1,  3, 2, 0, 1,
  1, 2, 3, 0,  1, 3, 2, 0,  2, 1, 3, 0,  3, 1, 2, 0,  2, 3, 1, 0,  3, 2, 1, 0,
];
const INVERT = [0, 1, 2, 4, 3, 5, 6, 7, 12, 18, 13, 19, 8, 10, 14, 20, 16, 22, 9, 11, 15, 21, 17, 23];

export const shuffleOrder = (ec: number) => ((ec >>> 13) & 31) % 24;

function lcgCrypt(d: Uint8Array, from: number, to: number, seed: number) {
  for (let i = from; i + 1 < to; i += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    d[i] ^= (seed >>> 16) & 0xff;
    d[i + 1] ^= seed >>> 24;
  }
}

function shuffle(d: Uint8Array, L: PkLayout, sv: number) {
  if (sv === 0) return;
  const src = d.slice(8, L.stored);
  for (let i = 0; i < 4; i++) {
    const from = POSITION[sv * 4 + i] * L.blockSize;
    d.set(src.subarray(from, from + L.blockSize), 8 + i * L.blockSize);
  }
}

export function decryptPk(enc: Uint8Array, L: PkLayout): Uint8Array {
  const d = enc.slice();
  const ec = u32le(d, 0);
  lcgCrypt(d, 8, L.stored, ec);
  if (d.length > L.stored) lcgCrypt(d, L.stored, d.length, ec);
  shuffle(d, L, shuffleOrder(ec));
  return d;
}

export function encryptPk(dec: Uint8Array, L: PkLayout): Uint8Array {
  const d = dec.slice();
  const ec = u32le(d, 0);
  shuffle(d, L, INVERT[shuffleOrder(ec)]);
  lcgCrypt(d, 8, L.stored, ec);
  if (d.length > L.stored) lcgCrypt(d, L.stored, d.length, ec);
  return d;
}

export function checksumPk(dec: Uint8Array, L: PkLayout) {
  let s = 0;
  for (let i = 8; i < L.stored; i += 2) s = (s + u16le(dec, i)) & 0xffff;
  return s;
}

export const isEmptySlot = (enc: Uint8Array) => u32le(enc, 0) === 0 && u16le(enc, 8) === 0;

export function emptySlot(L: PkLayout, withStats: boolean) {
  return encryptPk(new Uint8Array(withStats ? L.party : L.stored), L);
}

export function readText(d: Uint8Array, o: number, maxChars: number) {
  let s = "";
  for (let i = 0; i < maxChars; i++) {
    const c = u16le(d, o + i * 2);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

export function writeText(d: Uint8Array, o: number, bufChars: number, text: string, maxChars: number) {
  const n = Math.min(text.length, maxChars, bufChars);
  for (let i = 0; i < n; i++) w16le(d, o + i * 2, text.charCodeAt(i));
  if (n < bufChars) w16le(d, o + n * 2, 0);
}

export function cleanText16(s: string, max: number) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 || c === 0x7f || (c >= 0xd800 && c <= 0xdfff)) continue;
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

const NAME_BUF = 13;
const NAME_MAX = 12;
const STATS = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"];
const HYPER_BIT = [0, 1, 2, 5, 3, 4];
export const HYPER_KEYS = STATS.map((s) => `hyper${s}`);

const readDate = (d: Uint8Array, o: number) =>
  d[o] || d[o + 1] || d[o + 2] ? [2000 + d[o], d[o + 1], d[o + 2]] : [0, 0, 0];

function writeDate(d: Uint8Array, o: number, date: number[]) {
  const [y, mo, day] = date;
  d[o] = y >= 2000 ? y - 2000 : y;
  d[o + 1] = mo;
  d[o + 2] = day;
}

const speciesInfo = (D: GenData, species: number, form: number): SpeciesInfo | null => {
  const base = D.species[species] ?? null;
  return base?.f?.[form] ?? base;
};

export function decodePk(bytes: Uint8Array, L: PkLayout, D: GenData, hasStats: boolean, inParty: boolean): Mon | null {
  if (isEmptySlot(bytes)) return null;
  const m = newMon();
  m.raw = bytes.slice(0, hasStats ? L.party : L.stored);
  m.rawParty = hasStats;
  m.dirty = false;

  const d = decryptPk(m.raw, L);
  const species = L.internal ? toNational9(u16le(d, 8)) : u16le(d, 8);
  if (u16le(d, 4) !== 0 || checksumPk(d, L) !== u16le(d, 6) || !D.species[species]) {
    m.bad = true;
    return m;
  }

  m.ec = u32le(d, 0);
  m.species = species;
  m.item = u16le(d, 0x0a);
  m.tid = u16le(d, 0x0c);
  m.sid = u16le(d, 0x0e);
  m.exp = u32le(d, 0x10);
  m.ability = u16le(d, 0x14);
  m.abilityNum = d[0x16] & 7;
  m.markings = u16le(d, 0x18);
  m.pid = u32le(d, 0x1c);
  m.nature = d[0x20];
  m.statNature = d[0x21];
  m.fateful = (d[0x22] & 1) === 1;
  m.genderId = (d[0x22] >> L.genderShift) & 3;
  m.form = d[0x24];
  if (L.ext !== "pa8") m.ribbons = readModern(d, 0x34, 0x40, 111, 0x3c);
  for (let i = 0; i < 6; i++) m.evs[i] = d[0x26 + i];
  m.pokerus = d[0x32];

  m.nickname = readText(d, L.nick, NAME_BUF);
  for (let i = 0; i < 4; i++) {
    m.moves[i] = u16le(d, L.moves + i * 2);
    m.pp[i] = d[L.pp + i];
    m.ppUps[i] = d[L.ppUps + i];
    m.relearn[i] = u16le(d, L.relearn + i * 2);
  }
  const iv = u32le(d, L.iv);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.isNicknamed = iv >>> 31 === 1;
  m.status = u32le(d, L.status);

  m.xs.htName = readText(d, L.htName, NAME_BUF);
  m.x.htGender = d[L.htGender];
  m.x.htLanguage = d[L.htGender + 1];
  m.x.handler = d[L.handler];
  m.x.otFriendship = d[L.otFriend];
  m.x.htFriendship = d[L.htFriend];
  m.friendship = m.x.handler === 0 ? m.x.otFriendship : m.x.htFriendship;
  m.originGame = d[L.version];
  m.language = d[L.language];
  m.otName = readText(d, L.otName, NAME_BUF);
  m.eggDate = readDate(d, L.eggDate);
  m.metDate = readDate(d, L.metDate);
  m.eggLocation = u16le(d, L.eggLoc);
  m.metLocation = u16le(d, L.metLoc);
  m.ball = d[L.ball];
  m.metLevel = d[L.metLevel] & 0x7f;
  m.otGender = d[L.metLevel] >> 7;
  for (let i = 0; i < 6; i++) m.x[HYPER_KEYS[i]] = (d[L.hyper] >> HYPER_BIT[i]) & 1;
  m.x.height = d[L.height];
  m.x.weight = d[L.weight];
  if (L.scale >= 0) m.x.scale = d[L.scale];
  L.read(d, m);

  m.level = levelForExp(D, species, m.exp);
  if (inParty) {
    const hp = u16le(d, L.hpCur);
    const max = hasStats ? u16le(d, L.stored + 2) : L.stats(m, speciesInfo(D, species, m.form))[0];
    m.hp = hp === max ? -1 : hp;
  }
  return m;
}

function encodeCore(m: Mon, L: PkLayout, D: GenData): Uint8Array {
  const d = new Uint8Array(L.stored);
  const had = m.raw !== null;
  if (m.raw) d.set(decryptPk(m.raw, L).subarray(0, L.stored));
  else d[L.affixed] = 0xff;
  const was = [u16le(d, 8), d[0x24], d[L.height], d[L.weight]];
  if (L.ext !== "pa8") writeModern(d, 0x34, 0x40, 111, 0x3c, m.ribbons);

  w32le(d, 0, m.ec);
  w16le(d, 4, 0);
  w16le(d, 8, L.internal ? toInternal9(m.species) : m.species);
  w16le(d, 0x0a, m.item);
  w16le(d, 0x0c, m.tid);
  w16le(d, 0x0e, m.sid);
  w32le(d, 0x10, m.exp);
  w16le(d, 0x14, m.ability);
  d[0x16] = (d[0x16] & ~7) | (m.abilityNum & 7);
  w16le(d, 0x18, m.markings);
  w32le(d, 0x1c, m.pid);
  d[0x20] = m.nature;
  d[0x21] = m.statNature;
  d[0x22] = (d[0x22] & ~(1 | (3 << L.genderShift))) | (m.fateful ? 1 : 0) | ((m.genderId & 3) << L.genderShift);
  d[0x24] = m.form;
  for (let i = 0; i < 6; i++) d[0x26 + i] = m.evs[i];
  d[0x32] = m.pokerus;

  if (!had || readText(d, L.nick, NAME_BUF) !== m.nickname) writeText(d, L.nick, NAME_BUF, m.nickname, NAME_MAX);
  for (let i = 0; i < 4; i++) {
    w16le(d, L.moves + i * 2, m.moves[i]);
    d[L.pp + i] = m.pp[i];
    d[L.ppUps + i] = m.ppUps[i];
    w16le(d, L.relearn + i * 2, m.relearn[i]);
  }
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  if (m.isEgg) iv |= 1 << 30;
  if (m.isNicknamed) iv |= 1 << 31;
  w32le(d, L.iv, iv >>> 0);
  w32le(d, L.status, m.status);

  const htName = m.xs.htName ?? "";
  if (!had || readText(d, L.htName, NAME_BUF) !== htName) writeText(d, L.htName, NAME_BUF, htName, NAME_MAX);
  d[L.htGender] = m.x.htGender ?? 0;
  d[L.htGender + 1] = m.x.htLanguage ?? 0;
  d[L.handler] = m.x.handler ?? 0;
  if (m.x.otFriendship !== undefined) d[L.otFriend] = m.x.otFriendship;
  if (m.x.htFriendship !== undefined) d[L.htFriend] = m.x.htFriendship;
  d[(m.x.handler ?? 0) === 0 ? L.otFriend : L.htFriend] = m.friendship;
  d[L.version] = m.originGame;
  d[L.language] = m.language;
  if (!had || readText(d, L.otName, NAME_BUF) !== m.otName) writeText(d, L.otName, NAME_BUF, m.otName, NAME_MAX);
  writeDate(d, L.eggDate, m.eggDate);
  writeDate(d, L.metDate, m.metDate);
  w16le(d, L.eggLoc, m.eggLocation);
  w16le(d, L.metLoc, m.metLocation);
  d[L.ball] = m.ball;
  d[L.metLevel] = (m.metLevel & 0x7f) | ((m.otGender & 1) << 7);
  let hyper = d[L.hyper] & 0xc0;
  for (let i = 0; i < 6; i++) if (m.x[HYPER_KEYS[i]]) hyper |= 1 << HYPER_BIT[i];
  d[L.hyper] = hyper;
  d[L.height] = m.x.height ?? 0;
  d[L.weight] = m.x.weight ?? 0;
  if (L.scale >= 0) d[L.scale] = m.x.scale ?? 0;
  L.write(d, m);
  const body = speciesInfo(D, m.species, m.form);
  if (L.ext === "pa8" && body?.h && body.w && (!had || [u16le(d, 8), d[0x24], d[L.height], d[L.weight]].some((v, i) => v !== was[i]))) {
    // how big it is, in centimeters and tenths of a kilo
    const tall = f(f(f(d[L.height] / 255) * f(0.40000004)) + f(0.8)), heavy = f(f(f(d[L.weight] / 255) * f(0.40000004)) + f(0.8));
    const view = new DataView(d.buffer);
    view.setFloat32(0xac, f(tall * body.h), true);
    view.setFloat32(0xb0, f(f(tall * heavy) * body.w), true);
  }

  const max = L.stats(m, speciesInfo(D, m.species, m.form))[0];
  w16le(d, L.hpCur, m.hp < 0 ? max : Math.min(m.hp, max));
  w16le(d, 6, checksumPk(d, L));
  return d;
}

function statTail(m: Mon, L: PkLayout, D: GenData, old: Uint8Array | null): Uint8Array {
  const t = new Uint8Array(0x10);
  if (old) t.set(old);
  const s = L.stats(m, speciesInfo(D, m.species, m.form));
  t[0] = m.level;
  for (let i = 0; i < 6; i++) w16le(t, 2 + i * 2, s[i]);
  return t;
}

export interface PackOptions {
  stats: boolean;
  refresh?: boolean;
}

export function packPk(m: Mon, L: PkLayout, D: GenData, opt: PackOptions): Uint8Array {
  const size = opt.stats ? L.party : L.stored;
  const ec = m.raw ? u32le(m.raw, 0) : m.ec;
  const sealTail = (tail: Uint8Array) => {
    const t = tail.slice();
    lcgCrypt(t, 0, t.length, ec);
    return t;
  };

  if (m.raw && (m.bad || !m.dirty)) {
    if (!opt.stats) return m.raw.length === size ? m.raw : m.raw.slice(0, size);
    const keep = m.rawParty && (m.bad || !opt.refresh);
    if (keep) return m.raw;
    const out = new Uint8Array(size);
    out.set(m.raw.subarray(0, L.stored));
    const old = m.rawParty ? sealTail(m.raw.subarray(L.stored, L.party)) : null;
    out.set(sealTail(m.bad ? old ?? new Uint8Array(0x10) : statTail(m, L, D, old)), L.stored);
    return out;
  }

  const out = new Uint8Array(size);
  out.set(encryptPk(encodeCore(m, L, D), L));
  if (opt.stats) {
    const old = m.raw && m.rawParty ? sealTail(m.raw.subarray(L.stored, L.party)) : null;
    const t = statTail(m, L, D, old);
    lcgCrypt(t, 0, t.length, m.ec);
    out.set(t, L.stored);
  }
  return out;
}

export function exportPk(m: Mon, L: PkLayout, D: GenData): Uint8Array {
  return decryptPk(packPk(m, L, D, { stats: true, refresh: true }), L);
}

export function importPk(bytes: Uint8Array, L: PkLayout, D: GenData): Mon | null {
  if (bytes.length !== L.stored && bytes.length !== L.party) return null;
  const hasStats = bytes.length === L.party;
  for (const candidate of [encryptPk(bytes, L), bytes]) {
    const m = decodePk(candidate, L, D, hasStats, true);
    if (m && !m.bad) {
      m.dirty = true;
      return m;
    }
  }
  return null;
}

const natureEffect = (nature: number): [up: number, down: number] =>
  nature < 25 ? [Math.floor(nature / 5) + 1, (nature % 5) + 1] : [0, 0];

export function statsMain(m: Mon, info: SpeciesInfo | null): number[] {
  if (!info) return [0, 0, 0, 0, 0, 0];
  const out = info.s.map((base, i) => {
    const iv = m.x[HYPER_KEYS[i]] ? 31 : m.ivs[i];
    const core = Math.floor(((2 * base + iv + Math.floor(m.evs[i] / 4)) * m.level) / 100);
    if (i === 0) return base === 1 ? 1 : core + m.level + 10;
    return core + 5;
  });
  const [up, down] = natureEffect(m.statNature);
  if (up !== down) {
    out[up] = Math.floor((out[up] * 11) / 10);
    out[down] = Math.floor((out[down] * 9) / 10);
  }
  return out;
}

export const GV_KEYS = STATS.map((s) => `gv${s}`);
const GV_MULTIPLIER = [0, 2, 3, 4, 7, 8, 9, 14, 15, 16, 25];
const f = Math.fround;

export function statsLA(m: Mon, info: SpeciesInfo | null): number[] {
  if (!info) return [0, 0, 0, 0, 0, 0];
  const lv = m.level;
  const [up, down] = natureEffect(m.statNature);
  return info.s.map((base, i) => {
    const iv = m.x[HYPER_KEYS[i]] ? 31 : m.ivs[i];
    const bias = iv >= 31 ? 3 : iv >= 26 ? 2 : iv >= 20 ? 1 : 0;
    const mul = GV_MULTIPLIER[Math.min((m.x[GV_KEYS[i]] ?? 0) + bias, 10)];
    const effort = Math.floor(f(f(f(Math.sqrt(base) * mul) + lv) / f(2.5)) + 0.5);
    if (i === 0) return effort + Math.trunc(f(f(f(f(lv / f(100)) + 1) * base) + lv));
    let v = Math.trunc(f(f(f(f(lv / f(50)) + 1) * base) / f(1.5)));
    if (up !== down) {
      if (i === up) v = Math.floor((v * 110) / 100);
      if (i === down) v = Math.floor((v * 90) / 100);
    }
    return effort + v;
  });
}

const flag = (key: string, label: string, tab: FieldSpec["tab"]): FieldSpec => ({ key, label, tab, kind: "bool" });
const num = (key: string, label: string, tab: FieldSpec["tab"], max: number): FieldSpec =>
  ({ key, label, tab, kind: "num", max });

const handlerFields: FieldSpec[] = [
  { key: "handler", label: "Current handler", tab: "OT", kind: "pick", options: [[0, "Original Trainer"], [1, "Latest handler"]] },
  { key: "htName", label: "Handler name", tab: "OT", kind: "text", maxLen: NAME_MAX },
  { key: "htGender", label: "Handler gender", tab: "OT", kind: "pick", options: [[0, "Male"], [1, "Female"]] },
];
const hyperFields = STATS.map((s, i): FieldSpec => ({ ...flag(HYPER_KEYS[i], "Hyper Trained {stat}", "Stats"), vars: { stat: s } }));
const sizeFields = (scale: boolean) => [
  num("height", "Height scalar", "Main", 255),
  num("weight", "Weight scalar", "Main", 255),
  ...(scale ? [num("scale", "Scale", "Main", 255)] : []),
];

const bit = (d: Uint8Array, o: number, b: number) => (d[o] >> b) & 1;
function setBit(d: Uint8Array, o: number, b: number, on: unknown) {
  d[o] = on ? d[o] | (1 << b) : d[o] & ~(1 << b);
}

const hex64 = (d: Uint8Array, o: number) =>
  Array.from(d.subarray(o, o + 8), (b) => b.toString(16).padStart(2, "0")).reverse().join("").toUpperCase();
function writeHex64(d: Uint8Array, o: number, text: string | undefined) {
  if (text === undefined || !/^[0-9a-fA-F]{1,16}$/.test(text)) return;
  const s = text.padStart(16, "0");
  for (let i = 0; i < 8; i++) d[o + i] = parseInt(s.slice(14 - i * 2, 16 - i * 2), 16);
}

const size8 = { blockSize: 0x50, stored: 0x148, party: 0x158 };

export const PK8: PkLayout = {
  ext: "pk8", ...size8, genderShift: 2, internal: false,
  height: 0x50, weight: 0x51, scale: -1,
  nick: 0x58, moves: 0x72, pp: 0x7a, ppUps: 0x7e, relearn: 0x82, hpCur: 0x8a, iv: 0x8c, status: 0x94,
  htName: 0xa8, htGender: 0xc2, handler: 0xc4, htFriend: 0xc8, version: 0xde, language: 0xe2,
  otName: 0xf8, otFriend: 0x112, eggDate: 0x119, metDate: 0x11c, eggLoc: 0x120, metLoc: 0x122,
  ball: 0x124, metLevel: 0x125, hyper: 0x126, affixed: 0xe8,
  fields: [
    num("dynamax", "Dynamax Level", "Stats", 10),
    flag("gmax", "Gigantamax Factor", "Stats"),
    ...hyperFields, ...sizeFields(false), ...handlerFields,
  ],
  read(d, m) {
    m.x.dynamax = d[0x90];
    if (d[0xdf]) m.x.battleVersion = d[0xdf];
    if (d[0xe4]) m.x.evoCount = u16le(d, 0xe4);
    m.x.gmax = bit(d, 0x16, 4);
    for (const [key, ofs] of MEMORY8) m.x[key] = d[ofs];
    m.x.htTextVar = d[0xcc] | (d[0xcd] << 8);
    m.x.otTextVar = d[0x116] | (d[0x117] << 8);
  },
  write(d, m) {
    d[0x90] = m.x.dynamax ?? 0;
    if (m.x.battleVersion !== undefined) d[0xdf] = m.x.battleVersion;
    if (m.x.evoCount !== undefined) w16le(d, 0xe4, m.x.evoCount);
    setBit(d, 0x16, 4, m.x.gmax);
    for (const [key, ofs] of MEMORY8) d[ofs] = m.x[key] ?? d[ofs];
    for (const [key, ofs] of [["htTextVar", 0xcc], ["otTextVar", 0x116]] as [string, number][]) {
      if (m.x[key] === undefined) continue;
      d[ofs] = m.x[key] & 0xff;
      d[ofs + 1] = m.x[key] >> 8;
    }
  },
  init(m) {
    m.x.dynamax = m.x.gmax = 0;
    for (const [key] of MEMORY8) m.x[key] = 0;
    m.x.htTextVar = m.x.otTextVar = 0;
  },
  stats: statsMain,
};

export const PA8: PkLayout = {
  ext: "pa8", blockSize: 0x58, stored: 0x168, party: 0x178, genderShift: 2, internal: false,
  height: 0x50, weight: 0x51, scale: 0x52,
  nick: 0x60, moves: 0x54, pp: 0x5c, ppUps: 0x86, relearn: 0x8a, hpCur: 0x92, iv: 0x94, status: 0x9c,
  htName: 0xb8, htGender: 0xd2, handler: 0xd4, htFriend: 0xd8, version: 0xee, language: 0xf2,
  otName: 0x110, otFriend: 0x12a, eggDate: 0x131, metDate: 0x134, eggLoc: 0x138, metLoc: 0x13a,
  ball: 0x137, metLevel: 0x13d, hyper: 0x13e, affixed: 0xf8,
  fields: [
    flag("alpha", "Alpha", "Main"),
    flag("noble", "Noble", "Main"),
    ...STATS.map((s, i): FieldSpec => ({ ...num(GV_KEYS[i], "Effort Level {stat}", "Stats", 10), vars: { stat: s } })),
    num("alphaMove", "Alpha move", "Moves", 0xffff),
    { key: "mastered", label: "Mastered move flags (hex)", tab: "Moves", kind: "text", maxLen: 16 },
    { key: "purchased", label: "Purchased move flags (hex)", tab: "Moves", kind: "text", maxLen: 16 },
    ...hyperFields, ...sizeFields(true), ...handlerFields,
  ],
  read(d, m) {
    m.x.alpha = bit(d, 0x16, 5);
    m.x.noble = bit(d, 0x16, 6);
    for (let i = 0; i < 6; i++) m.x[GV_KEYS[i]] = d[0xa4 + i];
    m.x.alphaMove = u16le(d, 0x3e);
    if (d[0xf4] || d[0xf5]) m.x.evoCount = u16le(d, 0xf4);
    m.xs.purchased = hex64(d, 0x155);
    m.xs.mastered = hex64(d, 0x15d);
  },
  write(d, m) {
    setBit(d, 0x16, 5, m.x.alpha);
    setBit(d, 0x16, 6, m.x.noble);
    for (let i = 0; i < 6; i++) d[0xa4 + i] = m.x[GV_KEYS[i]] ?? 0;
    w16le(d, 0x3e, m.x.alphaMove ?? 0);
    if (m.x.evoCount !== undefined) w16le(d, 0xf4, m.x.evoCount);
    writeHex64(d, 0x155, m.xs.purchased);
    writeHex64(d, 0x15d, m.xs.mastered);
  },
  init(m) {
    m.x.alpha = m.x.noble = m.x.alphaMove = 0;
    for (const k of GV_KEYS) m.x[k] = 0;
    m.xs.purchased = m.xs.mastered = "0000000000000000";
    m.x.scale = m.x.height;
    m.ball = 28;
  },
  stats: statsLA,
};

const MEMORY8: [string, number][] = [
  ["htIntensity", 0xc9], ["htMemory", 0xca], ["htFeeling", 0xcb], ["otIntensity", 0x113], ["otMemory", 0x114], ["otFeeling", 0x118],
];

export const TYPE_NAMES = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel",
  "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark", "Fairy"];
export const TERA_NONE = 19;
export const TERA_STELLAR = 99;
const teraTypes: Option[] = [...TYPE_NAMES.map((n, i): Option => [i, n]), [TERA_STELLAR, "Stellar"]];

const layout9 = {
  ...size8, genderShift: 1, internal: true,
  height: 0x48, weight: 0x49, scale: 0x4a,
  nick: 0x58, moves: 0x72, pp: 0x7a, ppUps: 0x7e, relearn: 0x82, hpCur: 0x8a, iv: 0x8c, status: 0x90,
  htName: 0xa8, htGender: 0xc2, handler: 0xc4, htFriend: 0xc8, version: 0xce, language: 0xd5,
  otName: 0xf8, otFriend: 0x112, eggDate: 0x119, metDate: 0x11c, eggLoc: 0x120, metLoc: 0x122,
  ball: 0x124, metLevel: 0x125, hyper: 0x126, affixed: 0xd4,
};

export const PK9: PkLayout = {
  ext: "pk9", ...layout9,
  fields: [
    { key: "teraOrig", label: "Tera Type (original)", tab: "Main", kind: "pick", options: teraTypes },
    { key: "teraOver", label: "Tera Type (changed to)", tab: "Main", kind: "pick", options: [[TERA_NONE, "Not changed"], ...teraTypes] },
    num("obedience", "Obedience level", "OT", 100),
    ...hyperFields, ...sizeFields(true), ...handlerFields,
  ],
  read(d, m) {
    m.x.teraOrig = d[0x94];
    m.x.teraOver = d[0x95];
    m.x.obedience = d[0x11f];
    if (d[0xd0] || d[0xd1]) m.x.evoCount = u16le(d, 0xd0);
  },
  write(d, m) {
    d[0x94] = m.x.teraOrig ?? 0;
    d[0x95] = m.x.teraOver ?? TERA_NONE;
    d[0x11f] = m.x.obedience ?? 0;
    if (m.x.evoCount !== undefined) w16le(d, 0xd0, m.x.evoCount);
  },
  init(m, info) {
    m.x.teraOrig = Math.max(0, TYPE_NAMES.indexOf(info?.t[0] ?? "Normal"));
    m.x.teraOver = TERA_NONE;
    m.x.obedience = 0;
  },
  stats: statsMain,
};

export const PA9: PkLayout = {
  ext: "pa9", ...layout9,
  fields: [
    flag("alpha", "Alpha", "Main"),
    num("obedience", "Obedience level", "OT", 100),
    ...hyperFields, ...sizeFields(true), ...handlerFields,
  ],
  read(d, m) {
    m.x.alpha = d[0x23] ? 1 : 0;
    m.x.obedience = d[0x11f];
  },
  write(d, m) {
    if ((d[0x23] !== 0) !== !!m.x.alpha) d[0x23] = m.x.alpha ? 1 : 0;
    d[0x11f] = m.x.obedience ?? 0;
    // the moves from the dlc go in a second row, further up
    for (let i = 0; i * 2 < (m.xs.plus ?? "").length; i++) d[i < 34 ? 0xd6 + i : 0x94 + i - 34] |= parseInt(m.xs.plus.slice(i * 2, i * 2 + 2), 16);
  },
  init(m) {
    m.x.alpha = m.x.obedience = 0;
    // z-a only ever uses scale
    m.x.height = m.x.weight = 0;
  },
  stats: statsMain,
};

export function salvagePk(raw: Uint8Array, L: PkLayout, D: GenData, hasStats: boolean): Mon | null {
  const fixed = raw.slice();
  w16le(fixed, 6, checksumPk(decryptPk(fixed, L), L));
  w16le(fixed, 4, 0);
  const m = decodePk(fixed, L, D, hasStats, hasStats);
  return m && !m.bad ? m : null;
}
