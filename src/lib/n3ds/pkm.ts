import { isZero, u16le, u32le, w16le, w32le } from "../bytes";
import { levelForExp, type GenData, type SpeciesInfo } from "../data";
import { newMon, type FieldSpec, type Mon, type Option } from "../model";
import { BOX_SIZE, checksum67, cryptTail, decrypt67, encrypt67, PARTY_SIZE } from "./crypto";
import { readModern, writeModern } from "../ribbons";
import { readText, writeText } from "./text";

export interface Codec {
  gen: 6 | 7;
  data: GenData;
}

const NAME_BYTES = 26;
const NAME_CHARS = 12;
const NICK = 0x40;
const HANDLER = 0x78;
const OT = 0xb0;

const BYTE_FIELDS: [key: string, offset: number][] = [
  ["htGender", 0x92], ["handler", 0x93], ["htFriendship", 0xa2], ["htAffection", 0xa3], ["otAffection", 0xcb],
  ["country", 0xe0], ["region", 0xe1], ["consoleRegion", 0xe2],
  ["cool", 0x24], ["beauty", 0x25], ["cute", 0x26], ["smart", 0x27], ["tough", 0x28], ["sheen", 0x29],
  ["htIntensity", 0xa4], ["htMemory", 0xa5], ["htFeeling", 0xa6], ["otIntensity", 0xcc], ["otMemory", 0xcd], ["otFeeling", 0xd0],
];

export const MEMORY_KEYS = ["htIntensity", "htMemory", "htFeeling", "htTextVar", "otIntensity", "otMemory", "otFeeling", "otTextVar"];

const HYPER = ["hyperHP", "hyperAtk", "hyperDef", "hyperSpA", "hyperSpD", "hyperSpe"];
const HYPER_BY_STAT = [0, 1, 2, 5, 3, 4];
const MARKS = ["markCircle", "markTriangle", "markSquare", "markHeart", "markStar", "markDiamond"];

const YES_NO: Option[] = [[0, "No"], [1, "Yes"]];

export function extraFields(gen: 6 | 7): FieldSpec[] {
  const fields: FieldSpec[] = [
    { key: "handler", label: "Current handler", tab: "OT", kind: "pick", options: [[0, "Original Trainer"], [1, "Latest handler"]] },
    { key: "htName", label: "Handler name", tab: "OT", kind: "text", maxLen: NAME_CHARS },
    { key: "htGender", label: "Handler gender", tab: "OT", kind: "pick", options: [[0, "Male"], [1, "Female"]] },
    { key: "htFriendship", label: "Handler friendship", tab: "OT", kind: "num", max: 255 },
    { key: "otAffection", label: "OT affection", tab: "OT", kind: "num", max: 255 },
    { key: "htAffection", label: "Handler affection", tab: "OT", kind: "num", max: 255 },
    { key: "country", label: "3DS country", tab: "OT", kind: "num", max: 255 },
    { key: "region", label: "3DS sub-region", tab: "OT", kind: "num", max: 255 },
    { key: "consoleRegion", label: "3DS console region", tab: "OT", kind: "pick",
      options: [[0, "Japan"], [1, "Americas"], [2, "Europe"], [4, "China"], [5, "Korea"], [6, "Taiwan"]] },
  ];
  if (gen === 6) {
    fields.push({ key: "encounterType", label: "Encounter type (Gen 4)", tab: "Main", kind: "num", max: 255 });
  } else {
    for (const [i, stat] of ["HP", "Attack", "Defense", "Sp. Atk", "Sp. Def", "Speed"].entries()) {
      fields.push({ key: HYPER[i], label: "Hyper Trained {stat}", vars: { stat }, tab: "Stats", kind: "pick", options: YES_NO });
    }
    for (const [i, mark] of ["●", "▲", "■", "♥", "★", "◆"].entries()) {
      fields.push({ key: MARKS[i], label: "Marking {mark}", vars: { mark }, tab: "Main", kind: "pick", options: [[0, "None"], [1, "Blue"], [2, "Pink"]] });
    }
  }
  for (const [key, label] of [["cool", "Cool"], ["beauty", "Beauty"], ["cute", "Cute"], ["smart", "Clever"], ["tough", "Tough"], ["sheen", "Sheen"]]) {
    fields.push({ key, label: "Contest: {stat}", vars: { stat: label }, tab: "Stats", kind: "num", max: 255 });
  }
  return fields;
}

export function markingWord(m: Mon) {
  let word = m.markings & ~0xfff;
  MARKS.forEach((key, i) => { word |= ((m.x[key] ?? 0) & 3) << (i * 2); });
  return word & 0xffff;
}

const readDate = (d: Uint8Array, o: number) => (d[o] | d[o + 1] | d[o + 2] ? [2000 + d[o], d[o + 1], d[o + 2]] : [0, 0, 0]);

function writeDate(d: Uint8Array, o: number, date: number[]) {
  const [y = 0, mo = 0, day = 0] = date;
  d[o] = y >= 2000 ? y - 2000 : y;
  d[o + 1] = mo;
  d[o + 2] = day;
}

export function decodeMon(c: Codec, bytes: Uint8Array, party: boolean): Mon | null {
  if (bytes.length < BOX_SIZE || isZero(bytes.subarray(0, BOX_SIZE))) return null;
  const raw = bytes.slice(0, party && bytes.length >= PARTY_SIZE ? PARTY_SIZE : BOX_SIZE);
  const p = decrypt67(raw);
  const species = u16le(p, 0x08);
  const valid = checksum67(p) === u16le(p, 0x06) && u16le(p, 0x04) === 0;
  if (valid && species === 0) return null;

  const m = newMon();
  m.raw = raw;
  m.rawParty = raw.length === PARTY_SIZE;
  m.dirty = false;
  if (!valid || !c.data.species[species]) {
    m.bad = true;
    return m;
  }

  m.ec = u32le(p, 0x00);
  m.species = species;
  m.item = u16le(p, 0x0a);
  m.tid = u16le(p, 0x0c);
  m.sid = u16le(p, 0x0e);
  m.exp = u32le(p, 0x10);
  m.ability = p[0x14];
  m.abilityNum = c.gen === 7 ? p[0x15] & 7 : p[0x15];
  m.pid = u32le(p, 0x18);
  m.nature = p[0x1c];
  m.statNature = m.nature;
  m.fateful = (p[0x1d] & 1) === 1;
  m.genderId = (p[0x1d] >> 1) & 3;
  m.form = p[0x1d] >> 3;
  m.ribbons = readModern(p, 0x30, 0, c.gen === 6 ? 46 : 50, 0x38);
  for (let i = 0; i < 6; i++) m.evs[i] = p[0x1e + i];
  m.pokerus = p[0x2b];
  m.nickname = readText(p, NICK, NAME_BYTES);
  for (let i = 0; i < 4; i++) {
    m.moves[i] = u16le(p, 0x5a + i * 2);
    m.pp[i] = p[0x62 + i];
    m.ppUps[i] = p[0x66 + i];
    m.relearn[i] = u16le(p, 0x6a + i * 2);
  }
  const iv = u32le(p, 0x74);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.isNicknamed = iv >>> 31 === 1;
  m.xs.htName = readText(p, HANDLER, NAME_BYTES);
  m.otName = readText(p, OT, NAME_BYTES);
  m.friendship = p[0xca];
  m.eggDate = readDate(p, 0xd1);
  m.metDate = readDate(p, 0xd4);
  m.eggLocation = u16le(p, 0xd8);
  m.metLocation = u16le(p, 0xda);
  m.ball = p[0xdc];
  m.metLevel = p[0xdd] & 0x7f;
  m.otGender = p[0xdd] >> 7;
  m.originGame = p[0xdf];
  m.language = p[0xe3];
  for (const [key, ofs] of BYTE_FIELDS) m.x[key] = p[ofs];
  m.x.htTextVar = p[0xa8] | (p[0xa9] << 8);
  m.x.otTextVar = p[0xce] | (p[0xcf] << 8);
  // the two memory ribbons are only ever a count, their own bits stay empty
  if (p[0x34] & 0x60) m.x.memoryBits = (p[0x34] >> 5) & 3;

  if (c.gen === 6) {
    m.markings = p[0x2a];
    m.x.encounterType = p[0xde];
  } else {
    m.markings = u16le(p, 0x16);
    MARKS.forEach((key, i) => { m.x[key] = (m.markings >> (i * 2)) & 3; });
    HYPER.forEach((key, i) => { m.x[key] = (p[0xde] >> i) & 1; });
  }

  m.level = levelForExp(c.data, species, m.exp);
  if (m.rawParty) {
    m.status = u32le(p, 0xe8);
    const hp = u16le(p, 0xf0);
    m.hp = hp === u16le(p, 0xf2) ? -1 : hp;
  }
  return m;
}

function setName(p: Uint8Array, ofs: number, text: string, language: number, fresh: boolean) {
  if (fresh || readText(p, ofs, NAME_BYTES) !== text) writeText(p, ofs, NAME_BYTES, text, NAME_CHARS, language);
}

export function encodePlain(c: Codec, m: Mon): Uint8Array {
  const p = new Uint8Array(BOX_SIZE);
  const fresh = !m.raw;
  if (m.raw) p.set(decrypt67(m.raw).subarray(0, BOX_SIZE));
  writeModern(p, 0x30, 0, c.gen === 6 ? 46 : 50, 0x38, m.ribbons);
  if (m.x.memoryBits !== undefined) p[0x34] = (p[0x34] & ~0x60) | ((m.x.memoryBits & 3) << 5);

  w32le(p, 0x00, m.ec);
  w16le(p, 0x04, 0);
  w16le(p, 0x08, m.species);
  w16le(p, 0x0a, m.item);
  w16le(p, 0x0c, m.tid);
  w16le(p, 0x0e, m.sid);
  w32le(p, 0x10, m.exp);
  p[0x14] = m.ability;
  p[0x15] = c.gen === 7 ? (p[0x15] & ~7) | (m.abilityNum & 7) : m.abilityNum;
  w32le(p, 0x18, m.pid);
  p[0x1c] = m.nature;
  p[0x1d] = (m.fateful ? 1 : 0) | ((m.genderId & 3) << 1) | ((m.form & 31) << 3);
  for (let i = 0; i < 6; i++) p[0x1e + i] = m.evs[i];
  p[0x2b] = m.pokerus;
  setName(p, NICK, m.nickname, m.language, fresh);
  for (let i = 0; i < 4; i++) {
    w16le(p, 0x5a + i * 2, m.moves[i]);
    p[0x62 + i] = m.pp[i];
    p[0x66 + i] = m.ppUps[i];
    w16le(p, 0x6a + i * 2, m.relearn[i]);
  }
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  iv |= (m.isEgg ? 1 : 0) << 30;
  iv = (iv | ((m.isNicknamed ? 1 : 0) << 31)) >>> 0;
  w32le(p, 0x74, iv);
  setName(p, HANDLER, m.xs.htName ?? "", m.language, fresh);
  setName(p, OT, m.otName, m.language, fresh);
  p[0xca] = m.friendship;
  writeDate(p, 0xd1, m.eggDate);
  writeDate(p, 0xd4, m.metDate);
  w16le(p, 0xd8, m.eggLocation);
  w16le(p, 0xda, m.metLocation);
  p[0xdc] = m.ball;
  p[0xdd] = (m.metLevel & 0x7f) | ((m.otGender & 1) << 7);
  p[0xdf] = m.originGame;
  p[0xe3] = m.language;
  for (const [key, ofs] of BYTE_FIELDS) p[ofs] = m.x[key] ?? p[ofs];
  for (const [key, ofs] of [["htTextVar", 0xa8], ["otTextVar", 0xce]] as [string, number][]) {
    if (m.x[key] === undefined) continue;
    p[ofs] = m.x[key] & 0xff;
    p[ofs + 1] = m.x[key] >> 8;
  }

  if (c.gen === 6) {
    p[0x2a] = m.markings;
    p[0xde] = m.x.encounterType ?? p[0xde];
  } else {
    w16le(p, 0x16, markingWord(m));
    let flags = p[0xde];
    HYPER.forEach((key, i) => { flags = (flags & ~(1 << i)) | (((m.x[key] ?? 0) & 1) << i); });
    p[0xde] = flags;
  }

  w16le(p, 0x06, checksum67(p));
  return p;
}

export function statsOf(c: Codec, m: Mon, info: SpeciesInfo | null): number[] {
  if (!info) return [0, 0, 0, 0, 0, 0];
  const up = Math.floor(m.nature / 5);
  const down = m.nature % 5;
  return info.s.map((base, i) => {
    const iv = c.gen === 7 && m.x[HYPER[HYPER_BY_STAT[i]]] ? 31 : m.ivs[i];
    const core = Math.floor(((2 * base + iv + Math.floor(m.evs[i] / 4)) * m.level) / 100);
    if (i === 0) return base === 1 ? 1 : core + m.level + 10;
    let v = core + 5;
    if (up !== down && m.nature < 25) {
      if (i - 1 === up) v = Math.floor((v * 110) / 100);
      if (i - 1 === down) v = Math.floor((v * 90) / 100);
    }
    return v;
  });
}

export function packMon(c: Codec, m: Mon, party: boolean, info: SpeciesInfo | null): Uint8Array {
  const keep = m.raw !== null && (m.bad || !m.dirty);
  if (keep && m.rawParty === party) return m.raw!;
  const core = keep ? m.raw!.subarray(0, BOX_SIZE) : encrypt67(encodePlain(c, m));
  if (!party) return core.slice(0, BOX_SIZE);

  const out = new Uint8Array(PARTY_SIZE);
  out.set(core);
  const ec = u32le(core, 0);
  const tailSize = PARTY_SIZE - BOX_SIZE;
  const tail = m.raw && m.rawParty ? cryptTail(m.raw.subarray(BOX_SIZE, PARTY_SIZE), u32le(m.raw, 0)) : new Uint8Array(tailSize);
  const s = statsOf(c, m, m.bad ? null : info);
  w32le(tail, 0x00, m.status);
  tail[0x04] = m.bad ? 0 : m.level;
  w16le(tail, 0x08, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
  for (let i = 0; i < 6; i++) w16le(tail, 0x0a + i * 2, s[i]);
  out.set(cryptTail(tail, ec), BOX_SIZE);
  return out;
}

export const isShiny67 = (m: Mon) => ((m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 16;

export const HYPER_KEYS = HYPER;
export const MARK_KEYS = MARKS;

export function salvageMon(c: Codec, raw: Uint8Array, party: boolean): Mon | null {
  const fixed = raw.slice();
  w16le(fixed, 6, checksum67(decrypt67(fixed)));
  w16le(fixed, 4, 0);
  const m = decodeMon(c, fixed, party);
  return m && !m.bad ? m : null;
}
