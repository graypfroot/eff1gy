import { createHash } from "node:crypto";
import { encryptEntity, w16, w32, wstr } from "./fixtures-lgpe";

export type Revision = 0x25 | 0x2c | 0x32 | 0x34;

export const BDSP = {
  sizes: { 0x25: 0xe9828, 0x2c: 0xedc20, 0x32: 0xeed8c, 0x34: 0xef0a4 } as Record<Revision, number>,
  items: 0x0563c,
  party: 0x14098,
  layout: 0x148aa,
  boxes: 0x14ef4,
  config: 0x79b74,
  status: 0x79bb4,
  playtime: 0x79c04,
  hash: 0xe9818,
  slot: 0x158,
};

export function sealBDSP(file: Uint8Array) {
  file.fill(0, BDSP.hash, BDSP.hash + 16);
  file.set(createHash("md5").update(file).digest(), BDSP.hash);
  return file;
}

export interface Plain8 {
  ec: number; species: number; form?: number; exp?: number; nature?: number; statNature?: number; gender?: number;
  evs?: number[]; ivs?: number[]; item?: number; nickname?: string; hp?: number; level?: number; egg?: boolean;
}

export function plainPB8(f: Plain8): Uint8Array {
  const d = new Uint8Array(0x158);
  w32(d, 0x00, f.ec);
  w16(d, 0x08, f.species);
  w16(d, 0x0a, f.item ?? 234);
  w16(d, 0x0c, 12345);
  w16(d, 0x0e, 54321);
  w32(d, 0x10, f.exp ?? 0);
  w16(d, 0x14, 24);
  d[0x16] = 4 | 8;
  w16(d, 0x18, 0x0006);
  w32(d, 0x1c, 0x87654321);
  d[0x20] = f.nature ?? 0;
  d[0x21] = f.statNature ?? f.nature ?? 0;
  d[0x22] = 1 | ((f.gender ?? 0) << 2);
  w16(d, 0x24, f.form ?? 0);
  (f.evs ?? [0, 0, 0, 0, 0, 0]).forEach((v, i) => { d[0x26 + i] = v; });
  d.set([1, 2, 3, 4, 5, 6], 0x2c);
  d[0x32] = 0x41;
  d[0x34] = 0xa5;
  d[0x50] = 111;
  d[0x51] = 222;
  wstr(d, 0x58, f.nickname ?? "Test");
  [89, 337, 14, 0].forEach((v, i) => { w16(d, 0x72 + i * 2, v); d[0x7a + i] = 5 + i; d[0x7e + i] = 3 - i; });
  w16(d, 0x82, 33);
  w16(d, 0x8a, f.hp ?? 0);
  const ivs = f.ivs ?? [31, 31, 31, 31, 31, 31];
  w32(d, 0x8c, (ivs.reduce((a, v, i) => a | (v << (i * 5)), 0) | (f.egg ? 0x40000000 : 0)) >>> 0);
  w32(d, 0x94, 3);
  wstr(d, 0xa8, "Dawn");
  d[0xc2] = 1;
  d[0xc3] = 5;
  d[0xc4] = 1;
  d[0xc8] = 150;
  d[0xde] = 48;
  d[0xe2] = 2;
  d[0xe8] = 0xff;
  wstr(d, 0xf8, "ABC");
  d[0x112] = 70;
  d.set([21, 11, 18], 0x119);
  d.set([21, 11, 19], 0x11c);
  w16(d, 0x120, 60010);
  w16(d, 0x122, 446);
  d[0x124] = 11;
  d[0x125] = 1;
  d[0x126] = 0b000110;
  d[0x148] = f.level ?? 0;
  w16(d, 0x14a, f.hp ?? 0);
  return d;
}

export const encryptPB8 = (plain: Uint8Array) => encryptEntity(plain, 0x50);

export const emptyPB8 = () => {
  const d = new Uint8Array(0x158);
  w16(d, 0x120, 0xffff);
  w16(d, 0x122, 0xffff);
  d[0xe8] = 0xff;
  return encryptPB8(d);
};

export function blankBDSP(revision: Revision, pearl = false, party: Uint8Array[] = [], boxed: [box: number, index: number, mon: Uint8Array][] = []): Uint8Array {
  const file = new Uint8Array(BDSP.sizes[revision]);
  for (let i = 0x7a328; i < 0xe9818; i += 61) file[i] = (i * 13) & 0xff;
  for (let i = 0xe9828; i < file.length; i += 3) file[i] = i & 0xff;
  w32(file, 0, revision);

  wstr(file, BDSP.status, "ABC");
  w16(file, BDSP.status + 0x1c, 12345);
  w16(file, BDSP.status + 0x1e, 54321);
  w32(file, BDSP.status + 0x20, 3000);
  file[BDSP.status + 0x24] = 1;
  file[BDSP.status + 0x2b] = pearl ? 1 : 0;
  w32(file, BDSP.config + 4, 2);
  w16(file, BDSP.playtime, 12);
  file[BDSP.playtime + 2] = 34;
  file[BDSP.playtime + 3] = 56;

  party.forEach((m, i) => file.set(m, BDSP.party + i * BDSP.slot));
  file[BDSP.party + 6 * BDSP.slot] = party.length;
  for (let i = 0; i < 30; i++) file.set(emptyPB8(), BDSP.boxes + (39 * 30 + i) * BDSP.slot);
  for (const [box, index, m] of boxed) file.set(m, BDSP.boxes + (box * 30 + index) * BDSP.slot);

  wstr(file, BDSP.layout + 0x22 * 1, "Second");
  file[BDSP.layout + 0x61d] = 8;
  file[BDSP.layout + 0x61e] = 2;
  return sealBDSP(file);
}
