export function w16(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
}

export function w32(d: Uint8Array, o: number, v: number) {
  w16(d, o, v & 0xffff);
  w16(d, o + 2, v >>> 16);
}

export function wstr(d: Uint8Array, o: number, text: string) {
  [...text].forEach((ch, i) => w16(d, o + i * 2, ch.charCodeAt(0)));
  w16(d, o + text.length * 2, 0);
}

const ORDERS = [
  "ABCD", "ABDC", "ACBD", "ACDB", "ADBC", "ADCB", "BACD", "BADC", "BCAD", "BCDA", "BDAC", "BDCA",
  "CABD", "CADB", "CBAD", "CBDA", "CDAB", "CDBA", "DABC", "DACB", "DBAC", "DBCA", "DCAB", "DCBA",
];

export function encryptEntity(plain: Uint8Array, block: number): Uint8Array {
  const stored = 8 + block * 4;
  const d = plain.slice();
  let sum = 0;
  for (let i = 8; i < stored; i += 2) sum = (sum + (d[i] | (d[i + 1] << 8))) & 0xffff;
  w16(d, 6, sum);

  const ec = (d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24)) >>> 0;
  const order = ORDERS[((ec >>> 13) & 31) % 24];
  const out = d.slice();
  for (let k = 0; k < 4; k++) {
    const src = 8 + "ABCD".indexOf(order[k]) * block;
    out.set(d.subarray(src, src + block), 8 + k * block);
  }
  const crypt = (from: number, to: number) => {
    let seed = BigInt(ec);
    for (let o = from; o < to; o += 2) {
      seed = (seed * 0x41c64e6dn + 0x6073n) & 0xffffffffn;
      const key = Number(seed >> 16n);
      out[o] ^= key & 0xff;
      out[o + 1] ^= key >> 8;
    }
  };
  crypt(8, stored);
  crypt(stored, d.length);
  return out;
}

export const LGPE = {
  size: 0x100000,
  blockInfo: 0xb8600,
  blocks: [
    [0x00000, 0x00d90], [0x00e00, 0x00200], [0x01000, 0x00168], [0x01200, 0x01800], [0x02a00, 0x020e8],
    [0x04c00, 0x00930], [0x05600, 0x00004], [0x05800, 0x00130], [0x05a00, 0x00012], [0x05c00, 0x3f7a0],
    [0x45400, 0x00008], [0x45600, 0x00e90], [0x46600, 0x010a4], [0x47800, 0x000f0], [0x47a00, 0x06010],
    [0x4dc00, 0x00200], [0x4de00, 0x00098], [0x4e000, 0x00068], [0x4e200, 0x69780], [0xb7a00, 0x000b0],
    [0xb7c00, 0x00940],
  ],
  items: 0x00000,
  status: 0x01000,
  misc: 0x04c00,
  pointers: 0x05a00,
  storage: 0x05c00,
  playtime: 0x45400,
  slot: 260,
};

function crc16arc(d: Uint8Array) {
  let crc = 0;
  for (const b of d) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

export function sealLGPE(file: Uint8Array) {
  const bo = LGPE.blockInfo;
  file.set([0x46, 0x45, 0x45, 0x42], bo + 0x10);
  LGPE.blocks.forEach(([ofs, len], id) => {
    const e = bo + 0x14 + id * 8;
    w32(file, e, len);
    w16(file, e + 4, id);
    w16(file, e + 6, crc16arc(file.subarray(ofs, ofs + len)));
  });
  return file;
}

export interface Plain7 {
  ec: number; species: number; form?: number; tid?: number; sid?: number; exp?: number; pid?: number; nature?: number;
  gender?: number; avs?: number[]; ivs?: number[]; nickname?: string; ot?: string; moves?: number[]; friendship?: number;
  metLocation?: number; metLevel?: number; ball?: number; version?: number; height?: number; weight?: number;
}

export function plainPB7(f: Plain7): Uint8Array {
  const d = new Uint8Array(260);
  w32(d, 0x00, f.ec);
  w16(d, 0x08, f.species);
  w16(d, 0x0c, f.tid ?? 12345);
  w16(d, 0x0e, f.sid ?? 54321);
  w32(d, 0x10, f.exp ?? 0);
  d[0x14] = 9;
  d[0x15] = 1;
  w16(d, 0x16, 0x0005);
  w32(d, 0x18, f.pid ?? 0x12345678);
  d[0x1c] = f.nature ?? 0;
  d[0x1d] = 1 | ((f.gender ?? 0) << 1) | ((f.form ?? 0) << 3);
  (f.avs ?? [0, 0, 0, 0, 0, 0]).forEach((v, i) => { d[0x24 + i] = v; });
  d[0x3a] = f.height ?? 0;
  d[0x3b] = f.weight ?? 0;
  wstr(d, 0x40, f.nickname ?? "Test");
  (f.moves ?? [84, 0, 0, 0]).forEach((v, i) => { w16(d, 0x5a + i * 2, v); d[0x62 + i] = 7 + i; d[0x66 + i] = i; });
  w16(d, 0x6a, 45);
  const ivs = f.ivs ?? [31, 31, 31, 31, 31, 31];
  w32(d, 0x74, (ivs.reduce((a, v, i) => a | (v << (i * 5)), 0) | 0x80000000) >>> 0);
  wstr(d, 0x78, "Handler");
  d[0x92] = 1;
  d[0x93] = 0;
  d[0xa2] = 33;
  wstr(d, 0xb0, f.ot ?? "ABC");
  d[0xca] = f.friendship ?? 70;
  d.set([18, 11, 16], 0xd4);
  w16(d, 0xda, f.metLocation ?? 3);
  d[0xdc] = f.ball ?? 4;
  d[0xdd] = (f.metLevel ?? 5) | 0x80;
  d[0xde] = 0b100001;
  d[0xdf] = f.version ?? 42;
  d[0xe3] = 2;
  d[0xec] = 99;
  w16(d, 0xf0, 11);
  w16(d, 0xf2, 12);
  d[0x30] = 0xa5;
  d[0xac] = 77;
  return d;
}

export const encryptPB7 = (plain: Uint8Array) => encryptEntity(plain, 56);

export function blankLGPE(eevee = false, mons: Uint8Array[] = [], party: number[] = [], partner = 1001): Uint8Array {
  const file = new Uint8Array(LGPE.size);
  for (let i = 0x1200; i < 0x4c00; i += 7) file[i] = (i * 31) & 0xff;
  for (let i = 0xb8800; i < LGPE.size; i += 4099) file[i] = i & 0xff;

  const st = LGPE.status;
  w16(file, st, 12345);
  w16(file, st + 2, 54321);
  file[st + 4] = eevee ? 43 : 42;
  file[st + 5] = 0;
  file[st + 0x35] = 2;
  wstr(file, st + 0x38, "ABC");
  w16(file, st + 0x38 + 10, 0x1234);
  w32(file, LGPE.misc + 4, 3000);
  w16(file, LGPE.playtime, 12);
  file[LGPE.playtime + 2] = 34;
  file[LGPE.playtime + 3] = 56;

  mons.forEach((m, i) => file.set(m, LGPE.storage + i * LGPE.slot));
  for (let i = 0; i < 6; i++) w16(file, LGPE.pointers + i * 2, party[i] ?? 1001);
  w16(file, LGPE.pointers + 12, partner);
  w16(file, LGPE.pointers + 14, mons.length);
  w32(file, LGPE.blockInfo, 0xdeadbeef);
  w32(file, LGPE.blockInfo + 8, 0x12345678);
  return sealLGPE(file);
}
