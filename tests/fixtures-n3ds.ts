export function w16(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
}

export function w32(d: Uint8Array, o: number, v: number) {
  w16(d, o, v & 0xffff);
  w16(d, o + 2, (v >>> 16) & 0xffff);
}

export const r16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
export const r32 = (d: Uint8Array, o: number) => (r16(d, o) | (r16(d, o + 2) << 16)) >>> 0;

export function utf16(d: Uint8Array, o: number, text: string) {
  [...text].forEach((ch, i) => w16(d, o + i * 2, ch.charCodeAt(0)));
  w16(d, o + text.length * 2, 0);
}

export function crcCcitt(d: Uint8Array) {
  let c = 0xffff;
  for (const b of d) {
    c ^= b << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

const NIBBLES = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
export function crcUsb(d: Uint8Array) {
  let c = 0xffff;
  for (const b of d) {
    c = NIBBLES[(c ^ b) & 15] ^ (c >>> 4);
    c = NIBBLES[(c ^ (b >> 4)) & 15] ^ (c >>> 4);
  }
  return ~c & 0xffff;
}

export function filler(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s >>> 24;
  };
}

const STORED = [
  "ABCD", "ABDC", "ACBD", "ACDB", "ADBC", "ADCB", "BACD", "BADC", "BCAD", "BCDA", "BDAC", "BDCA",
  "CABD", "CADB", "CBAD", "CBDA", "CDAB", "CDBA", "DABC", "DACB", "DBAC", "DBCA", "DCAB", "DCBA",
];

function lcg(d: Uint8Array, from: number, to: number, seed: number) {
  let s = BigInt(seed);
  for (let i = from; i < to; i += 2) {
    s = (s * 0x41c64e6dn + 0x6073n) & 0xffffffffn;
    w16(d, i, r16(d, i) ^ Number(s >> 16n));
  }
}

export function encryptPk(plain: Uint8Array) {
  const ec = r32(plain, 0);
  const out = plain.slice();
  const order = STORED[((ec >>> 13) & 31) % 24];
  for (let pos = 0; pos < 4; pos++) {
    const block = "ABCD".indexOf(order[pos]);
    out.set(plain.subarray(8 + block * 56, 8 + block * 56 + 56), 8 + pos * 56);
  }
  lcg(out, 8, 232, ec);
  if (out.length > 232) lcg(out, 232, out.length, ec);
  return out;
}

export function decryptPk(stored: Uint8Array) {
  const ec = r32(stored, 0);
  const work = stored.slice();
  lcg(work, 8, 232, ec);
  if (work.length > 232) lcg(work, 232, work.length, ec);
  const out = work.slice();
  const order = STORED[((ec >>> 13) & 31) % 24];
  for (let pos = 0; pos < 4; pos++) {
    const block = "ABCD".indexOf(order[pos]);
    out.set(work.subarray(8 + pos * 56, 8 + pos * 56 + 56), 8 + block * 56);
  }
  return out;
}

export function pkChecksum(plain: Uint8Array) {
  let s = 0;
  for (let i = 8; i < 232; i += 2) s = (s + r16(plain, i)) & 0xffff;
  return s;
}

export interface HandMade {
  gen: 6 | 7;
  ec: number;
  species: number;
  form?: number;
  nickname: string;
}

export function handMadePk(o: HandMade): Uint8Array {
  const p = new Uint8Array(232);
  w32(p, 0x00, o.ec);
  w16(p, 0x08, o.species);
  w16(p, 0x0a, 234);
  w16(p, 0x0c, 11111);
  w16(p, 0x0e, 22222);
  w32(p, 0x10, 125000);
  p[0x14] = 66;
  p[0x15] = 1;
  if (o.gen === 7) w16(p, 0x16, 0b10_01_00_00_10_01);
  w32(p, 0x18, 0xdeadbeef);
  p[0x1c] = 3;
  p[0x1d] = 1 | (1 << 1) | ((o.form ?? 0) << 3);
  p.set([4, 252, 0, 252, 0, 0], 0x1e);
  p.set([10, 20, 30, 40, 50, 60], 0x24);
  if (o.gen === 6) p[0x2a] = 0b100101;
  p[0x2b] = 0x21;
  utf16(p, 0x40, o.nickname);
  [53, 394, 89, 337].forEach((mv, i) => w16(p, 0x5a + i * 2, mv));
  p.set([15, 15, 10, 15], 0x62);
  p.set([0, 3, 2, 1], 0x66);
  [52, 10, 0, 0].forEach((mv, i) => w16(p, 0x6a + i * 2, mv));
  w32(p, 0x74, (31 | (30 << 5) | (29 << 10) | (28 << 15) | (27 << 20) | (26 << 25) | (1 << 31)) >>> 0);
  utf16(p, 0x78, "Hilda");
  p[0x92] = 1;
  p[0x93] = 1;
  p[0xa2] = 77;
  p[0xa3] = 5;
  utf16(p, 0xb0, "Calem");
  p[0xca] = 200;
  p[0xcb] = 9;
  p.set([13, 10, 12], 0xd1);
  p.set([14, 11, 21], 0xd4);
  w16(p, 0xd8, 60002);
  w16(p, 0xda, 8);
  p[0xdc] = 11;
  p[0xdd] = 1 | 0x80;
  p[0xde] = o.gen === 6 ? 4 : 0b100101;
  p[0xdf] = o.gen === 6 ? 24 : 30;
  p[0xe0] = 49;
  p[0xe1] = 7;
  p[0xe2] = 1;
  p[0xe3] = 2;
  w16(p, 0x06, pkChecksum(p));
  return p;
}

export interface Shape {
  size: number;
  blocks: [number, number][];
  crc: (d: Uint8Array) => number;
  items: number;
  party: number;
  boxes: number;
  boxCount: number;
  boxNames: number;
  currentBox: number;
  status: number;
  language: number;
  trainerName: number;
  money: number;
  playTime: number;
  version: number;
}

export function lay(lengths: number[]): [number, number][] {
  let o = 0;
  return lengths.map((len) => {
    const at = o;
    o += (len + 0x1ff) & ~0x1ff;
    return [at, len];
  });
}

export function sumBlocks(file: Uint8Array, shape: Shape, blank?: [block: number, from: number, to: number]) {
  const table = shape.size - 0x200 + 0x14;
  shape.blocks.forEach(([ofs, len], i) => {
    const block = file.slice(ofs, ofs + len);
    if (blank && blank[0] === i) block.fill(0, blank[1], blank[2]);
    w32(file, table + i * 8, len);
    w16(file, table + i * 8 + 4, i);
    w16(file, table + i * 8 + 6, shape.crc(block));
  });
}

export function blankSave(shape: Shape, seed: number): Uint8Array {
  const file = new Uint8Array(shape.size);
  const next = filler(seed);
  for (const [ofs, len] of shape.blocks) for (let i = 0; i < len; i++) file[ofs + i] = next();

  const [bag, bagLen] = shape.blocks[shape.items];
  file.fill(0, bag, bag + bagLen);

  const footer = shape.size - 0x200;
  w32(file, footer, 0x5eed0001);
  w32(file, footer + 8, 0x5eed0002);
  file.set([0x46, 0x45, 0x45, 0x42], footer + 0x10);

  const empty = encryptPk(new Uint8Array(260));
  for (let i = 0; i < 6; i++) file.set(empty, shape.party + i * 260);
  file[shape.party + 6 * 260] = 0;
  file.fill(0, shape.party + 6 * 260 + 1, shape.party + 6 * 260 + 4);
  for (let i = 0; i < shape.boxCount * 30; i++) file.set(empty.subarray(0, 232), shape.boxes + i * 232);
  for (let b = 0; b < shape.boxCount; b++) {
    file.fill(0, shape.boxNames + b * 0x22, shape.boxNames + (b + 1) * 0x22);
    utf16(file, shape.boxNames + b * 0x22, `Box ${b + 1}`);
  }
  file[shape.currentBox] = 2;

  w16(file, shape.status, 12345);
  w16(file, shape.status + 2, 54321);
  file[shape.status + 4] = shape.version;
  file[shape.status + 5] = 0;
  file[shape.language] = 2;
  file.fill(0, shape.trainerName, shape.trainerName + 0x1a);
  utf16(file, shape.trainerName, "ABC");
  w32(file, shape.money, 3000);
  w16(file, shape.playTime, 12);
  file[shape.playTime + 2] = 34;
  file[shape.playTime + 3] = 56;
  return file;
}
