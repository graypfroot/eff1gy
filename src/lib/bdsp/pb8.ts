import raw from "../../data/bdsp.json";
import { u16le, u32le, w16le, w32le } from "../bytes";
import { levelForExp, loadData, type RawData } from "../data";
import { newMon, type Mon } from "../model";
import { readModern, writeModern } from "../ribbons";
import {
  applyNature, decryptMon, encryptMon, HT_BIT, HT_KEYS, readDate, readStr, sum16, writeDate, writeStr, type Info,
} from "../lgpe/shared";

export const D = loadData(8, raw as unknown as RawData);

export const SIZE = 0x158;
export const STORED = 0x148;
const BLOCK = 0x50;
export const NO_LOCATION = 0xffff;

export const CONTEST_KEYS = ["cool", "beauty", "cute", "smart", "tough", "sheen"];

export const info8b = (m: Mon): Info | null => {
  const base = D.species[m.species] ?? null;
  return base?.f?.[m.form] ?? base;
};

export const decrypt8b = (bytes: Uint8Array) => decryptMon(bytes, BLOCK);
export const encrypt8b = (plain: Uint8Array) => encryptMon(plain, BLOCK);

export const valid8b = (d: Uint8Array) => u16le(d, 4) === 0 && sum16(d, 8, STORED) === u16le(d, 6);

export function decode8b(bytes: Uint8Array, party: boolean): Mon | null {
  if (u32le(bytes, 0) === 0 && u16le(bytes, 8) === 0) return null;
  const rawBytes = new Uint8Array(SIZE);
  rawBytes.set(bytes.subarray(0, SIZE));
  const d = decrypt8b(rawBytes);
  const ok = valid8b(d);
  const species = u16le(d, 8);
  if (ok && species === 0) return null;

  const m = newMon();
  m.raw = rawBytes;
  m.rawParty = party;
  m.dirty = false;
  if (!ok || !D.species[species]) {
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
  m.genderId = (d[0x22] >> 2) & 3;
  m.form = d[0x24];
  m.ribbons = readModern(d, 0x34, 0x40, 111, 0x3c);
  for (let i = 0; i < 6; i++) {
    m.evs[i] = d[0x26 + i];
    m.x[CONTEST_KEYS[i]] = d[0x2c + i];
    m.x[HT_KEYS[i]] = (d[0x126] >> HT_BIT[i]) & 1;
  }
  m.pokerus = d[0x32];
  m.x.height = d[0x50];
  m.x.weight = d[0x51];
  m.nickname = readStr(d, 0x58);
  for (let i = 0; i < 4; i++) {
    m.moves[i] = u16le(d, 0x72 + i * 2);
    m.pp[i] = d[0x7a + i];
    m.ppUps[i] = d[0x7e + i];
    m.relearn[i] = u16le(d, 0x82 + i * 2);
  }
  const iv = u32le(d, 0x8c);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.isNicknamed = iv >>> 31 === 1;
  m.status = u32le(d, 0x94);
  m.xs.htName = readStr(d, 0xa8);
  m.x.htGender = d[0xc2];
  m.x.htLanguage = d[0xc3];
  m.x.handler = d[0xc4];
  m.originGame = d[0xde];
  m.language = d[0xe2];
  m.otName = readStr(d, 0xf8);
  m.friendship = d[m.x.handler ? 0xc8 : 0x112];
  m.eggDate = readDate(d, 0x119);
  m.metDate = readDate(d, 0x11c);
  m.eggLocation = u16le(d, 0x120);
  m.metLocation = u16le(d, 0x122);
  m.ball = d[0x124];
  m.metLevel = d[0x125] & 0x7f;
  m.otGender = d[0x125] >> 7;

  m.level = levelForExp(D, species, m.exp);
  const hp = u16le(d, 0x8a);
  m.hp = hp === u16le(d, 0x14a) ? -1 : hp;
  return m;
}

export function stats8b(m: Mon): number[] {
  const info = info8b(m);
  if (!info) return [0, 0, 0, 0, 0, 0];
  const stats = info.s.map((base, i) => {
    const iv = m.x[HT_KEYS[i]] ? 31 : m.ivs[i];
    const core = Math.floor(((2 * base + iv + Math.floor(m.evs[i] / 4)) * m.level) / 100);
    if (i === 0) return base === 1 ? 1 : core + m.level + 10;
    return core + 5;
  });
  applyNature(stats, m.statNature);
  return stats;
}

function writeBattleStats(d: Uint8Array, m: Mon) {
  const s = stats8b(m);
  d[0x148] = m.level;
  w16le(d, 0x14a, s[0]);
  w16le(d, 0x14c, s[1]);
  w16le(d, 0x14e, s[2]);
  w16le(d, 0x150, s[3]);
  w16le(d, 0x152, s[4]);
  w16le(d, 0x154, s[5]);
  return s;
}

export function encode8b(m: Mon): Uint8Array {
  const fresh = !m.raw;
  const d = m.raw ? decrypt8b(m.raw) : new Uint8Array(SIZE);
  writeModern(d, 0x34, 0x40, 111, 0x3c, m.ribbons);

  w32le(d, 0, m.ec);
  w16le(d, 4, 0);
  w16le(d, 8, m.species);
  w16le(d, 0x0a, m.item);
  w16le(d, 0x0c, m.tid);
  w16le(d, 0x0e, m.sid);
  w32le(d, 0x10, m.exp);
  w16le(d, 0x14, m.ability);
  d[0x16] = (d[0x16] & 0xf8) | (m.abilityNum & 7);
  w16le(d, 0x18, m.markings);
  w32le(d, 0x1c, m.pid);
  d[0x20] = m.nature;
  d[0x21] = m.statNature;
  d[0x22] = (d[0x22] & 0xf2) | (m.fateful ? 1 : 0) | ((m.genderId & 3) << 2);
  w16le(d, 0x24, m.form & 0xff);
  let flags = d[0x126] & 0xc0;
  for (let i = 0; i < 6; i++) {
    d[0x26 + i] = m.evs[i];
    d[0x2c + i] = m.x[CONTEST_KEYS[i]] ?? 0;
    if (m.x[HT_KEYS[i]]) flags |= 1 << HT_BIT[i];
  }
  d[0x126] = flags;
  d[0x32] = m.pokerus;
  d[0x50] = m.x.height ?? 0;
  d[0x51] = m.x.weight ?? 0;
  if (fresh || readStr(d, 0x58) !== m.nickname) writeStr(d, 0x58, 13, m.nickname, 12);
  for (let i = 0; i < 4; i++) {
    w16le(d, 0x72 + i * 2, m.moves[i]);
    d[0x7a + i] = m.pp[i];
    d[0x7e + i] = m.ppUps[i];
    w16le(d, 0x82 + i * 2, m.relearn[i]);
  }
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  iv |= (m.isEgg ? 1 : 0) << 30;
  w32le(d, 0x8c, (iv | ((m.isNicknamed ? 1 : 0) << 31)) >>> 0);
  w32le(d, 0x94, m.status);
  if (fresh || readStr(d, 0xa8) !== (m.xs.htName ?? "")) writeStr(d, 0xa8, 13, m.xs.htName ?? "", 12);
  d[0xc2] = m.x.htGender ?? 0;
  d[0xc3] = m.x.htLanguage ?? 0;
  d[0xc4] = m.x.handler ? 1 : 0;
  d[0xde] = m.originGame;
  d[0xe2] = m.language;
  if (fresh) d[0xe8] = 0xff;
  if (fresh || readStr(d, 0xf8) !== m.otName) writeStr(d, 0xf8, 13, m.otName, 12);
  d[m.x.handler ? 0xc8 : 0x112] = m.friendship;
  writeDate(d, 0x119, m.eggDate);
  writeDate(d, 0x11c, m.metDate);
  w16le(d, 0x120, m.eggLocation);
  w16le(d, 0x122, m.metLocation);
  d[0x124] = m.ball;
  d[0x125] = (m.metLevel & 0x7f) | ((m.otGender & 1) << 7);

  const s = writeBattleStats(d, m);
  w16le(d, 0x8a, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
  w16le(d, 6, sum16(d, 8, STORED));
  return encrypt8b(d);
}

export function pack8b(m: Mon, party: boolean): Uint8Array {
  if (!m.raw || (m.dirty && !m.bad)) return encode8b(m);
  if (m.bad || !party || m.rawParty) return m.raw;
  const d = decrypt8b(m.raw);
  const full = u16le(d, 0x8a) === u16le(d, 0x14a);
  const s = writeBattleStats(d, m);
  const hp = full ? s[0] : Math.min(u16le(d, 0x8a), s[0]);
  if (hp !== u16le(d, 0x8a)) {
    w16le(d, 0x8a, hp);
    w16le(d, 6, sum16(d, 8, STORED));
  }
  return encrypt8b(d);
}

export const EMPTY = (() => {
  const d = new Uint8Array(SIZE);
  w16le(d, 0x120, NO_LOCATION);
  w16le(d, 0x122, NO_LOCATION);
  d[0xe8] = 0xff;
  w16le(d, 6, sum16(d, 8, STORED));
  return encrypt8b(d);
})();
