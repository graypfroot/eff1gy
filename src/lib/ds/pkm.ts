import { rand32, u16le, u32le, w16le, w32le } from "../bytes";
import { levelForExp, type GenData, type SpeciesInfo } from "../data";
import { newMon, type Gender, type Mon } from "../model";
import { DS_HOENN, DS_SINNOH, readBits, SINNOH_CONTEST, writeBits } from "../ribbons";
import type { TextCodec } from "./text";

export const BOX_SIZE = 136;
const BLOCK = 32;

const ORDERS = [
  "ABCD", "ABDC", "ACBD", "ACDB", "ADBC", "ADCB", "BACD", "BADC", "BCAD", "BCDA", "BDAC", "BDCA",
  "CABD", "CADB", "CBAD", "CBDA", "CDAB", "CDBA", "DABC", "DACB", "DBAC", "DBCA", "DCAB", "DCBA",
];

export type DsSpecies = SpeciesInfo & { h?: number };

export interface DsFormat {
  gen: 4 | 5;
  data: GenData;
  partySize: number;
  text: TextCodec;
  forms: Record<string, string[]>;
}

const CONTEST = ["cool", "beauty", "cute", "smart", "tough", "sheen"];
export const X_KEYS: Record<4 | 5, string[]> = {
  4: [...CONTEST, "shinyLeaf", "encounter"],
  5: [...CONTEST, "hiddenAbility", "nSparkle", "pokestarFame", "encounter"],
};

function keystream(d: Uint8Array, from: number, to: number, seed: number) {
  for (let i = from; i + 1 < to; i += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    d[i] ^= (seed >>> 16) & 0xff;
    d[i + 1] ^= seed >>> 24;
  }
}

const orderOf = (pid: number) => ORDERS[((pid >>> 13) & 31) % 24];

export function decryptDs(stored: Uint8Array): Uint8Array {
  const d = stored.slice();
  const pid = u32le(d, 0);
  keystream(d, 8, BOX_SIZE, u16le(d, 6));
  if (d.length > BOX_SIZE) keystream(d, BOX_SIZE, d.length, pid);
  const order = orderOf(pid);
  const out = d.slice();
  for (let k = 0; k < 4; k++) {
    const block = order.charCodeAt(k) - 65;
    out.set(d.subarray(8 + k * BLOCK, 8 + (k + 1) * BLOCK), 8 + block * BLOCK);
  }
  return out;
}

export function encryptDs(plain: Uint8Array): Uint8Array {
  const pid = u32le(plain, 0);
  const order = orderOf(pid);
  const out = plain.slice();
  for (let k = 0; k < 4; k++) {
    const block = order.charCodeAt(k) - 65;
    out.set(plain.subarray(8 + block * BLOCK, 8 + (block + 1) * BLOCK), 8 + k * BLOCK);
  }
  keystream(out, 8, BOX_SIZE, u16le(out, 6));
  if (out.length > BOX_SIZE) keystream(out, BOX_SIZE, out.length, pid);
  return out;
}

export function sum16(plain: Uint8Array) {
  let s = 0;
  for (let i = 8; i < BOX_SIZE; i += 2) s = (s + u16le(plain, i)) & 0xffff;
  return s;
}

export const emptyDs = (size: number) => encryptDs(new Uint8Array(size));

export function infoOf(f: DsFormat, m: Mon): DsSpecies | null {
  const base = f.data.species[m.species] ?? null;
  return base?.f?.[m.form] ?? base;
}

export const natureOf = (f: DsFormat, m: Mon) => (f.gen === 4 ? m.pid % 25 : m.nature);

export function statsDs(f: DsFormat, m: Mon): number[] {
  const info = infoOf(f, m);
  if (!info) return [0, 0, 0, 0, 0, 0];
  const nature = natureOf(f, m);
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

export function genderIdFor(threshold: number, pid: number) {
  if (threshold === 255) return 2;
  if (threshold === 254) return 1;
  if (threshold === 0) return 0;
  return (pid & 0xff) >= threshold ? 0 : 1;
}

export function genderDs(f: DsFormat, m: Mon): Gender {
  const t = f.data.species[m.species]?.g ?? 255;
  if (t === 255) return "-";
  if (t === 254) return "F";
  if (t === 0) return "M";
  return m.genderId === 1 ? "F" : "M";
}

export const shinyDs = (m: Mon) => ((m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 8;

export const abilityShift = (f: DsFormat, m: Mon) => (f.gen === 5 && m.originGame >= 20 ? 16 : 0);

export function rollPidDs(f: DsFormat, m: Mon, want: { nature?: number; gender?: Gender; shiny?: boolean; abilityBit?: number }): number {
  const t = f.data.species[m.species]?.g ?? 255;
  const nature = f.gen === 4 ? want.nature ?? m.pid % 25 : -1;
  const fixedGender = t === 255 || t === 254 || t === 0;
  const gender = want.gender ?? genderDs(f, m);
  const shiny = want.shiny ?? shinyDs(m);
  const shift = abilityShift(f, m);
  const bit = want.abilityBit ?? (m.pid >>> shift) & 1;
  for (let n = 0; n < 2_000_000; n++) {
    let pid = rand32();
    if (shiny) {
      const lo = pid & 0xffff;
      pid = ((((m.tid ^ m.sid ^ lo ^ (pid >>> 29)) & 0xffff) << 16) | lo) >>> 0;
    }
    if (nature >= 0 && pid % 25 !== nature) continue;
    if (((pid >>> shift) & 1) !== bit) continue;
    if (!fixedGender && gender !== "-" && ((pid & 0xff) >= t ? "M" : "F") !== gender) continue;
    if (!shiny && ((m.tid ^ m.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8) continue;
    return pid;
  }
  return m.pid;
}

const date = (p: Uint8Array, o: number) => (p[o] || p[o + 1] || p[o + 2] ? [2000 + p[o], p[o + 1], p[o + 2]] : [0, 0, 0]);

function putDate(p: Uint8Array, o: number, d: number[]) {
  p[o] = d[0] >= 2000 ? d[0] - 2000 : d[0];
  p[o + 1] = d[1];
  p[o + 2] = d[2];
}

const isBlank = (d: Uint8Array) => d.every((b) => b === 0) || d.every((b) => b === 0xff);

export function decodeDs(f: DsFormat, bytes: Uint8Array, party: boolean): Mon | null {
  const size = party ? f.partySize : BOX_SIZE;
  if (bytes.length < size || isBlank(bytes.subarray(0, BOX_SIZE))) return null;
  const raw = bytes.slice(0, size);
  const p = decryptDs(raw);
  const valid = sum16(p) === u16le(p, 6);
  const species = u16le(p, 8);
  if (valid && species === 0) return null;

  const m = newMon();
  m.raw = raw;
  m.rawParty = party;
  m.dirty = false;
  if (!valid || (u16le(p, 4) & 4) !== 0 || !f.data.species[species]) {
    m.bad = true;
    return m;
  }

  m.pid = u32le(p, 0);
  m.species = species;
  m.item = u16le(p, 0x0a);
  m.tid = u16le(p, 0x0c);
  m.sid = u16le(p, 0x0e);
  m.exp = u32le(p, 0x10);
  m.friendship = p[0x14];
  m.ability = p[0x15];
  m.markings = p[0x16];
  m.language = p[0x17];
  for (let i = 0; i < 6; i++) m.evs[i] = p[0x18 + i];
  CONTEST.forEach((key, i) => { m.x[key] = p[0x1e + i]; });
  for (let i = 0; i < 4; i++) {
    m.moves[i] = u16le(p, 0x28 + i * 2);
    m.pp[i] = p[0x30 + i];
    m.ppUps[i] = p[0x34 + i];
  }
  const iv = u32le(p, 0x38);
  for (let i = 0; i < 6; i++) m.ivs[i] = (iv >>> (i * 5)) & 31;
  m.isEgg = ((iv >>> 30) & 1) === 1;
  m.isNicknamed = iv >>> 31 === 1;
  m.fateful = (p[0x40] & 1) === 1;
  m.genderId = (p[0x40] >> 1) & 3;
  m.form = p[0x40] >> 3;
  m.ribbons = [...readBits(u32le(p, 0x24), DS_SINNOH), ...readBits(u32le(p, 0x3c), DS_HOENN), ...readBits(u32le(p, 0x60), SINNOH_CONTEST)];
  m.nickname = f.text.read(p, 0x48, 22);
  m.originGame = p[0x5f];
  m.otName = f.text.read(p, 0x68, 16);
  m.eggDate = date(p, 0x78);
  m.metDate = date(p, 0x7b);
  m.pokerus = p[0x82];
  m.metLevel = p[0x84] & 0x7f;
  m.otGender = p[0x84] >> 7;
  m.x.encounter = p[0x85];
  if (f.gen === 4) {
    m.nature = m.pid % 25;
    m.x.shinyLeaf = p[0x41];
    m.eggLocation = u16le(p, 0x44) || u16le(p, 0x7e);
    m.metLocation = u16le(p, 0x46) || u16le(p, 0x80);
    m.ball = Math.max(p[0x83], p[0x86]);
  } else {
    m.nature = p[0x41];
    m.x.hiddenAbility = p[0x42] & 1;
    m.x.nSparkle = (p[0x42] >> 1) & 1;
    m.x.pokestarFame = p[0x87];
    m.eggLocation = u16le(p, 0x7e);
    m.metLocation = u16le(p, 0x80);
    m.ball = p[0x83];
  }

  m.level = levelForExp(f.data, species, m.exp);
  if (party) {
    m.status = u32le(p, 0x88);
    const hp = u16le(p, 0x8e);
    m.hp = hp === u16le(p, 0x90) ? -1 : hp;
  }
  if (m.genderId !== genderIdFor(f.data.species[species]!.g, m.pid)) odd.set(m, oddKey(m));
  return m;
}

function putLocation4(p: Uint8Array, extended: number, original: number, value: number, laterGame: boolean) {
  if ((u16le(p, extended) || u16le(p, original)) === value) return;
  const onlyLater = (value > 111 && value < 2000) || (value > 2010 && value < 3000);
  const keep = laterGame || u16le(p, extended) !== 0;
  w16le(p, original, onlyLater ? 3002 : value);
  w16le(p, extended, onlyLater || keep ? value : 0);
}

export function plainDs(f: DsFormat, m: Mon): Uint8Array {
  if (m.raw && (m.bad || !m.dirty)) return decryptDs(m.raw.subarray(0, BOX_SIZE));
  const p = new Uint8Array(BOX_SIZE);
  if (m.raw) p.set(decryptDs(m.raw.subarray(0, BOX_SIZE)));
  const x = (key: string) => (m.x[key] ?? 0) & 0xff;

  w32le(p, 0, m.pid);
  w16le(p, 0x08, m.species);
  w16le(p, 0x0a, m.item);
  w16le(p, 0x0c, m.tid);
  w16le(p, 0x0e, m.sid);
  w32le(p, 0x10, m.exp);
  p[0x14] = m.friendship;
  p[0x15] = m.ability;
  w32le(p, 0x24, writeBits(u32le(p, 0x24), DS_SINNOH, m.ribbons));
  w32le(p, 0x3c, writeBits(u32le(p, 0x3c), DS_HOENN, m.ribbons));
  w32le(p, 0x60, writeBits(u32le(p, 0x60), SINNOH_CONTEST, m.ribbons));
  p[0x16] = m.markings;
  p[0x17] = m.language;
  for (let i = 0; i < 6; i++) p[0x18 + i] = m.evs[i];
  CONTEST.forEach((key, i) => { p[0x1e + i] = x(key); });
  for (let i = 0; i < 4; i++) {
    w16le(p, 0x28 + i * 2, m.moves[i]);
    p[0x30 + i] = m.pp[i];
    p[0x34 + i] = m.ppUps[i];
  }
  let iv = 0;
  for (let i = 0; i < 6; i++) iv |= (m.ivs[i] & 31) << (i * 5);
  if (m.isEgg) iv |= 1 << 30;
  if (m.isNicknamed) iv |= 1 << 31;
  w32le(p, 0x38, iv >>> 0);
  p[0x40] = (m.fateful ? 1 : 0) | ((m.genderId & 3) << 1) | ((m.form & 31) << 3);

  if (!m.raw) {
    f.text.write(p, 0x48, 22, m.nickname, 10, f.text.pad);
    f.text.write(p, 0x68, 16, m.otName, 7, f.text.pad);
  } else {
    if (f.text.read(p, 0x48, 22) !== m.nickname) f.text.write(p, 0x48, 22, m.nickname, 10);
    if (f.text.read(p, 0x68, 16) !== m.otName) f.text.write(p, 0x68, 16, m.otName, 7);
  }
  p[0x5f] = m.originGame;
  putDate(p, 0x78, m.eggDate);
  putDate(p, 0x7b, m.metDate);
  p[0x82] = m.pokerus;
  p[0x84] = (m.metLevel & 0x7f) | ((m.otGender & 1) << 7);
  p[0x85] = x("encounter");

  if (f.gen === 4) {
    const later = m.originGame === 12 || m.originGame === 7 || m.originGame === 8;
    p[0x41] = x("shinyLeaf");
    putLocation4(p, 0x44, 0x7e, m.eggLocation, later);
    putLocation4(p, 0x46, 0x80, m.metLocation, later);
    if (Math.max(p[0x83], p[0x86]) !== m.ball) {
      // mystery gifts only fill in the old spot, even in heartgold and soulsilver
      const johto = ((m.originGame === 7 || m.originGame === 8) && !m.fateful) || m.ball > 16 || p[0x86] !== 0;
      p[0x83] = m.ball <= 16 ? m.ball : 4;
      p[0x86] = johto ? m.ball : 0;
    }
  } else {
    p[0x41] = m.nature;
    p[0x42] = (p[0x42] & ~3) | (x("hiddenAbility") ? 1 : 0) | (x("nSparkle") ? 2 : 0);
    p[0x87] = x("pokestarFame");
    w16le(p, 0x7e, m.eggLocation);
    w16le(p, 0x80, m.metLocation);
    p[0x83] = m.ball;
  }

  w16le(p, 6, sum16(p));
  return p;
}

export function packDs(f: DsFormat, m: Mon, party: boolean): Uint8Array {
  const keep = m.raw !== null && (m.bad || !m.dirty);
  if (keep && m.rawParty === party) return m.raw!;
  const core = keep ? m.raw!.slice(0, BOX_SIZE) : encryptDs(plainDs(f, m));
  if (!party) return core;

  const ext = new Uint8Array(f.partySize - BOX_SIZE);
  if (m.raw && m.rawParty) ext.set(decryptDs(m.raw).subarray(BOX_SIZE));
  const s = statsDs(f, m);
  w32le(ext, 0x00, m.status);
  ext[0x04] = m.level;
  w16le(ext, 0x06, m.hp < 0 ? s[0] : Math.min(m.hp, s[0]));
  for (let i = 0; i < 6; i++) w16le(ext, 0x08 + i * 2, s[i]);
  keystream(ext, 0, ext.length, u32le(core, 0));

  const out = new Uint8Array(f.partySize);
  out.set(core);
  out.set(ext, BOX_SIZE);
  return out;
}

const odd = new WeakMap<Mon, string>();
const oddKey = (m: Mon) => `${m.pid}:${m.species}`;

export function fixupDs(f: DsFormat, m: Mon) {
  if (f.gen === 4) m.nature = m.pid % 25;
  if (odd.get(m) === oddKey(m)) return;
  odd.delete(m);
  m.genderId = genderIdFor(f.data.species[m.species]?.g ?? 255, m.pid);
}

export function salvageDs(f: DsFormat, raw: Uint8Array, party: boolean): Mon | null {
  const fixed = raw.slice();
  w16le(fixed, 6, sum16(decryptDs(fixed)));
  fixed[4] &= ~4;
  const m = decodeDs(f, fixed, party);
  return m && !m.bad ? m : null;
}
