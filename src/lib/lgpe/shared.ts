import { localName } from "../names";
import { u16le, u32le, w16le } from "../bytes";
import type { SpeciesInfo } from "../data";
import { SaveFile, type Gender, type Mon, type Option } from "../model";

export type Info = SpeciesInfo & { fn?: string[]; h?: number; w?: number };

const POSITION = [
  0, 1, 2, 3, 0, 1, 3, 2, 0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 3, 2, 1,
  1, 0, 2, 3, 1, 0, 3, 2, 2, 0, 1, 3, 3, 0, 1, 2, 2, 0, 3, 1, 3, 0, 2, 1,
  1, 2, 0, 3, 1, 3, 0, 2, 2, 1, 0, 3, 3, 1, 0, 2, 2, 3, 0, 1, 3, 2, 0, 1,
  1, 2, 3, 0, 1, 3, 2, 0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 3, 2, 1, 0,
];

const shuffleValue = (ec: number) => ((ec >>> 13) & 31) % 24;

function stream(d: Uint8Array, start: number, end: number, seed: number) {
  for (let o = start; o < end; o += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    d[o] ^= (seed >>> 16) & 0xff;
    d[o + 1] ^= seed >>> 24;
  }
}

export function decryptMon(src: Uint8Array, block: number): Uint8Array {
  const stored = 8 + block * 4;
  const mixed = src.slice();
  const ec = u32le(mixed, 0);
  stream(mixed, 8, stored, ec);
  if (mixed.length > stored) stream(mixed, stored, mixed.length, ec);
  const sv = shuffleValue(ec);
  const out = mixed.slice();
  for (let i = 0; i < 4; i++) {
    const from = 8 + POSITION[sv * 4 + i] * block;
    out.set(mixed.subarray(from, from + block), 8 + i * block);
  }
  return out;
}

export function encryptMon(plain: Uint8Array, block: number): Uint8Array {
  const stored = 8 + block * 4;
  const ec = u32le(plain, 0);
  const sv = shuffleValue(ec);
  const out = plain.slice();
  for (let i = 0; i < 4; i++) out.set(plain.subarray(8 + i * block, 8 + (i + 1) * block), 8 + POSITION[sv * 4 + i] * block);
  stream(out, 8, stored, ec);
  if (out.length > stored) stream(out, stored, out.length, ec);
  return out;
}

export function sum16(d: Uint8Array, start: number, end: number) {
  let s = 0;
  for (let i = start; i < end; i += 2) s = (s + u16le(d, i)) & 0xffff;
  return s;
}

export function readStr(d: Uint8Array, o: number, chars = 13) {
  let s = "";
  for (let i = 0; i < chars; i++) {
    const c = u16le(d, o + i * 2);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

export function writeStr(d: Uint8Array, o: number, chars: number, text: string, max: number, clear = false) {
  if (clear) d.fill(0, o, o + chars * 2);
  const t = cleanText(text, Math.min(max, chars));
  for (let i = 0; i < t.length; i++) w16le(d, o + i * 2, t.charCodeAt(i));
  if (t.length < chars) w16le(d, o + t.length * 2, 0);
}

export function cleanText(s: string, max: number) {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 || c === 0x7f) continue;
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

export function readDate(d: Uint8Array, o: number): number[] {
  return d[o] === 0 && d[o + 1] === 0 && d[o + 2] === 0 ? [0, 0, 0] : [2000 + d[o], d[o + 1], d[o + 2]];
}

export function writeDate(d: Uint8Array, o: number, date: number[]) {
  const [y, mo, day] = date;
  d[o] = y >= 2000 ? Math.min(255, y - 2000) : 0;
  d[o + 1] = mo & 0xff;
  d[o + 2] = day & 0xff;
}

export function today(): number[] {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()];
}

export function applyNature(stats: number[], nature: number) {
  const up = Math.floor(nature / 5);
  const down = nature % 5;
  if (nature >= 25 || up === down) return;
  stats[up + 1] = Math.floor((stats[up + 1] * 11) / 10);
  stats[down + 1] = Math.floor((stats[down + 1] * 9) / 10);
}

export const HT_BIT = [0, 1, 2, 5, 3, 4];
export const STAT_KEYS = ["Hp", "Atk", "Def", "Spe", "SpA", "SpD"];
export const HT_KEYS = STAT_KEYS.map((k) => `ht${k}`);
const STAT_LABELS = ["HP", "Attack", "Defense", "Speed", "Sp. Atk", "Sp. Def"];
export const statLabel = (i: number) => STAT_LABELS[i];

const shinyXor = (m: Mon) => (m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff;

export const abilitySlot = (m: Mon) => (m.abilityNum === 4 ? 2 : m.abilityNum === 2 ? 1 : 0);

export const LANGUAGES: Option[] = [
  [1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"], [8, "KOR"], [9, "CHS"], [10, "CHT"],
];

export abstract class SwitchSave extends SaveFile {
  readonly nickLen = 12;
  readonly otLen = 12;
  readonly maxCoins = 0;
  override readonly maxEv: number = 252;

  gender = (m: Mon): Gender => (m.genderId === 0 ? "M" : m.genderId === 1 ? "F" : "-");
  isShiny = (m: Mon) => shinyXor(m) < 16;
  cleanText = cleanText;

  setShiny(m: Mon, shiny: boolean) {
    if (shiny === this.isShiny(m)) return;
    const low = m.pid & 0xffff;
    m.pid = shiny ? (((m.tid ^ m.sid ^ low) << 16) | low) >>> 0 : (m.pid ^ 0x10000000) >>> 0;
    m.dirty = true;
  }

  override nature(m: Mon) {
    return m.nature;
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
    const ids = info?.ai ?? [];
    const out: Option[] = [];
    ids.forEach((id, slot) => {
      if (ids.indexOf(id) === slot) out.push([slot, (info!.a?.[slot] ?? `#${id}`) + (slot === 2 ? " (H)" : "")]);
    });
    return out;
  }

  override abilityValue(m: Mon) {
    const ids = this.info(m)?.ai ?? [];
    const slot = abilitySlot(m);
    const id = ids[slot] === undefined || (ids.includes(m.ability) && ids[slot] !== m.ability) ? m.ability : ids[slot];
    return Math.max(0, ids.indexOf(id));
  }

  override setAbility(m: Mon, slot: number) {
    m.abilityNum = [1, 2, 4][slot] ?? 1;
    m.ability = this.info(m)?.ai?.[slot] ?? m.ability;
    m.dirty = true;
  }

  override formOptions(m: Mon): Option[] {
    const base = this.data.species[m.species] as Info | null;
    if (!base?.f) return [];
    const out: Option[] = [];
    base.f.forEach((_, i) => {
      const label = base.fn?.[i] ?? `Form ${i}`;
      if (label) out.push([i, label]);
    });
    return out;
  }

  override defaultName(species: number, language = 2) {
    return this.cleanText(localName(language, species) ?? this.data.species[species]?.n ?? "", this.nickLen);
  }

  override setSpecies(m: Mon, species: number) {
    super.setSpecies(m, species);
    this.fixup(m);
  }

  override fixup(m: Mon) {
    const info = this.info(m);
    if (!info) return;
    if (info.g === 255) m.genderId = 2;
    else if (info.g === 254) m.genderId = 1;
    else if (info.g === 0) m.genderId = 0;
    else if (m.genderId > 1) m.genderId = 0;
    if (info.ai && !info.ai.includes(m.ability)) m.ability = info.ai[abilitySlot(m)] ?? info.ai[0];
  }
}
