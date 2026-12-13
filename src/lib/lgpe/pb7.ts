import raw from "../../data/lgpe.json";
import { u16le, u32le, w16le, w32le } from "../bytes";
import { levelForExp, loadData, type RawData } from "../data";
import { newMon, type Mon } from "../model";
import {
  decryptMon, encryptMon, HT_BIT, HT_KEYS, readDate, readStr, STAT_KEYS, sum16, writeDate, writeStr, type Info,
} from "./shared";

export const D = loadData(7, raw as unknown as RawData);

export const SIZE = 260;
const STORED = 0xe8;
const BLOCK = 56;

export const AV_KEYS = STAT_KEYS.map((k) => `av${k}`);

const F = Math.fround;

export const info7b = (m: Mon): Info | null => {
  const base = D.species[m.species] ?? null;
  return base?.f?.[m.form] ?? base;
};

export const decrypt7b = (bytes: Uint8Array) => decryptMon(bytes, BLOCK);
export const encrypt7b = (plain: Uint8Array) => encryptMon(plain, BLOCK);

export const valid7b = (d: Uint8Array) => u16le(d, 4) === 0 && sum16(d, 8, STORED) === u16le(d, 6);

export function decode7b(bytes: Uint8Array, party: boolean): Mon | null {
  if (u32le(bytes, 0) === 0 && u16le(bytes, 8) === 0) return null;
  const rawBytes = new Uint8Array(SIZE);
  rawBytes.set(bytes.subarray(0, SIZE));
  const d = decrypt7b(rawBytes);
  const ok = valid7b(d);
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
  m.ability = d[0x14];
  m.abilityNum = d[0x15] & 7;
  m.x.favorite = (d[0x15] >> 3) & 1;
  m.markings = u16le(d, 0x16);
  m.pid = u32le(d, 0x18);
  m.nature = d[0x1c];
  m.statNature = m.nature;
  m.fateful = (d[0x1d] & 1) === 1;
  m.genderId = (d[0x1d] >> 1) & 3;
  m.form = d[0x1d] >> 3;
  for (let i = 0; i < 6; i++) {
    m.evs[i] = d[0x1e + i];
    m.x[AV_KEYS[i]] = d[0x24 + i];
    m.x[HT_KEYS[i]] = (d[0xde] >> HT_BIT[i]) & 1;
  }
  m.pokerus = d[0x2b];
  m.x.height = d[0x3a];
  m.x.weight = d[0x3b];
  m.nickname = readStr(d, 0x40);
  for (let i = 0; i < 4; i++) {
    m.moves[i] = u16le(d, 0x5a + i * 2);
    m.pp[i] = d[0x62 + i];
    m.ppUps[i] = d[0x66 + i];
    m.relearn[i] = u16le(d, 0x6a + i * 2);
  }
  const iv = u32le(d, 0x74);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.isNicknamed = iv >>> 31 === 1;
  m.xs.htName = readStr(d, 0x78);
  m.x.htGender = d[0x92];
  m.x.handler = d[0x93];
  m.otName = readStr(d, 0xb0);
  m.friendship = d[m.x.handler ? 0xa2 : 0xca];
  m.eggDate = readDate(d, 0xd1);
  m.metDate = readDate(d, 0xd4);
  m.eggLocation = u16le(d, 0xd8);
  m.metLocation = u16le(d, 0xda);
  m.ball = d[0xdc];
  m.metLevel = d[0xdd] & 0x7f;
  m.otGender = d[0xdd] >> 7;
  m.originGame = d[0xdf];
  m.language = d[0xe3];

  m.level = levelForExp(D, species, m.exp);
  m.status = u32le(d, 0xe8);
  const hp = u16le(d, 0xf0);
  m.hp = hp === u16le(d, 0xf2) ? -1 : hp;
  return m;
}

function friendScalar(friendship: number) {
  return Math.trunc(F(F(F(F(friendship / 255) / 10) + 1) * 100));
}

function coreStat(m: Mon, info: Info, i: number) {
  const iv = m.x[HT_KEYS[i]] ? 31 : m.ivs[i];
  const core = Math.floor(((iv + 2 * info.s[i]) * m.level) / 100);
  if (i === 0) return core + 10 + m.level;
  let v = core + 5;
  const up = Math.floor(m.nature / 5);
  const down = m.nature % 5;
  if (m.nature < 25 && up !== down) {
    if (i - 1 === up) v = Math.floor((v * 110) / 100);
    else if (i - 1 === down) v = Math.floor((v * 90) / 100);
  }
  return v;
}

export function stats7b(m: Mon): number[] {
  const info = info7b(m);
  if (!info) return [0, 0, 0, 0, 0, 0];
  const scalar = friendScalar(m.friendship);
  return info.s.map((_, i) => {
    const v = coreStat(m, info, i);
    const av = m.x[AV_KEYS[i]] ?? 0;
    return (av + (i === 0 ? v : Math.floor((scalar * v) / 100))) & 0xffff;
  });
}

export function cp7b(m: Mon): number {
  const info = info7b(m);
  if (!info) return 0;
  const scalar = friendScalar(m.friendship);
  let sum = 0;
  let awake = 0;
  for (let i = 0; i < 6; i++) {
    const v = coreStat(m, info, i);
    sum += i === 0 ? v : Math.floor((v * scalar) / 100);
    awake += m.x[AV_KEYS[i]] ?? 0;
  }
  const base = Math.trunc(F(F(F(sum * 6) * m.level) / 100));
  const bonus = awake === 0 ? 0 : Math.trunc(F(awake * F(F(F(m.level * 4) / 100) + 2)));
  return Math.min(10000, base + bonus);
}

const heightRatio = (scalar: number) => F(F(F(scalar / 255) * F(0.79999995)) + F(0.6));
const weightRatio = (scalar: number) => F(F(F(scalar / 255) * F(0.40000004)) + F(0.8));

export function size7b(info: Info, height: number, weight: number): [number, number] | null {
  if (info.h === undefined || info.w === undefined) return null;
  const hr = heightRatio(height);
  return [F(hr * info.h), F(hr * F(weightRatio(weight) * info.w))];
}

function writeBattleStats(d: Uint8Array, m: Mon) {
  const s = stats7b(m);
  const oldMax = u16le(d, 0xf2);
  const oldHp = u16le(d, 0xf0);
  d[0xec] = m.level;
  const hp = m.dirty ? (m.hp < 0 ? s[0] : m.hp) : oldHp === oldMax ? s[0] : oldHp;
  w16le(d, 0xf0, Math.min(hp, s[0]));
  w16le(d, 0xf2, s[0]);
  w16le(d, 0xf4, s[1]);
  w16le(d, 0xf6, s[2]);
  w16le(d, 0xf8, s[3]);
  w16le(d, 0xfa, s[4]);
  w16le(d, 0xfc, s[5]);
  w16le(d, 0xfe, cp7b(m));
}

export function encode7b(m: Mon): Uint8Array {
  const fresh = !m.raw;
  const d = m.raw ? decrypt7b(m.raw) : new Uint8Array(SIZE);
  const view = new DataView(d.buffer);
  const before = { species: u16le(d, 8), form: d[0x1d] >> 3, height: d[0x3a], weight: d[0x3b] };

  w32le(d, 0, m.ec);
  w16le(d, 4, 0);
  w16le(d, 8, m.species);
  w16le(d, 0x0a, m.item);
  w16le(d, 0x0c, m.tid);
  w16le(d, 0x0e, m.sid);
  w32le(d, 0x10, m.exp);
  d[0x14] = m.ability;
  d[0x15] = (d[0x15] & 0xf0) | (m.abilityNum & 7) | (m.x.favorite ? 8 : 0);
  w16le(d, 0x16, m.markings);
  w32le(d, 0x18, m.pid);
  d[0x1c] = m.nature;
  d[0x1d] = (m.fateful ? 1 : 0) | ((m.genderId & 3) << 1) | ((m.form & 31) << 3);
  let flags = d[0xde] & 0xc0;
  for (let i = 0; i < 6; i++) {
    d[0x1e + i] = m.evs[i];
    d[0x24 + i] = m.x[AV_KEYS[i]] ?? 0;
    if (m.x[HT_KEYS[i]]) flags |= 1 << HT_BIT[i];
  }
  d[0xde] = flags;
  d[0x2b] = m.pokerus;
  d[0x3a] = m.x.height ?? 0;
  d[0x3b] = m.x.weight ?? 0;
  if (fresh || readStr(d, 0x40) !== m.nickname) writeStr(d, 0x40, 13, m.nickname, 12);
  for (let i = 0; i < 4; i++) {
    w16le(d, 0x5a + i * 2, m.moves[i]);
    d[0x62 + i] = m.pp[i];
    d[0x66 + i] = m.ppUps[i];
    w16le(d, 0x6a + i * 2, m.relearn[i]);
  }
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  iv |= (m.isEgg ? 1 : 0) << 30;
  w32le(d, 0x74, (iv | ((m.isNicknamed ? 1 : 0) << 31)) >>> 0);
  if (fresh || readStr(d, 0x78) !== (m.xs.htName ?? "")) writeStr(d, 0x78, 13, m.xs.htName ?? "", 12);
  d[0x92] = m.x.htGender ?? 0;
  d[0x93] = m.x.handler ? 1 : 0;
  if (fresh || readStr(d, 0xb0) !== m.otName) writeStr(d, 0xb0, 13, m.otName, 12);
  d[m.x.handler ? 0xa2 : 0xca] = m.friendship;
  writeDate(d, 0xd1, m.eggDate);
  writeDate(d, 0xd4, m.metDate);
  w16le(d, 0xd8, m.eggLocation);
  w16le(d, 0xda, m.metLocation);
  d[0xdc] = m.ball;
  d[0xdd] = (m.metLevel & 0x7f) | ((m.otGender & 1) << 7);
  d[0xdf] = m.originGame;
  d[0xe3] = m.language;

  if (fresh) {
    d[0xac] = 100;
    d[0xad] = 100;
    writeDate(d, 0xcb, m.metDate);
  }
  const info = info7b(m);
  if (info && (fresh || before.species !== m.species || before.form !== m.form ||
    before.height !== d[0x3a] || before.weight !== d[0x3b])) {
    const size = size7b(info, d[0x3a], d[0x3b]);
    if (size) {
      view.setFloat32(0x2c, size[0], true);
      view.setFloat32(0xe4, size[1], true);
    }
  }

  w32le(d, 0xe8, m.status);
  writeBattleStats(d, m);
  w16le(d, 6, sum16(d, 8, STORED));
  return encrypt7b(d);
}

export function pack7b(m: Mon, party: boolean): Uint8Array {
  if (!m.raw || (m.dirty && !m.bad)) return encode7b(m);
  if (m.bad || !party || m.rawParty) return m.raw;
  const d = decrypt7b(m.raw);
  writeBattleStats(d, m);
  return encrypt7b(d);
}
