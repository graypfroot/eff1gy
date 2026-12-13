import { createHash } from "node:crypto";

export interface FBlock {
  key: number;
  type: number;
  sub?: number;
  data: Uint8Array;
}

export const TYPE_SIZE: Record<number, number> = { 3: 1, 8: 1, 9: 2, 10: 4, 11: 8, 12: 1, 13: 2, 14: 4, 15: 8, 16: 4, 17: 8 };

const fromHex = (s: string) => Uint8Array.from(s.replace(/\s/g, "").match(/../g)!, (b) => parseInt(b, 16));

const PAD = fromHex(`
  A0 92 D1 06 07 DB 32 A1 AE 01 F5 C5 1E 84 4F E3 53 CA 37 F4 A7 B0 4D A0 18 B7 C2 97 DA 5F 53 2B
  75 FA 48 16 F8 D4 8A 6F 61 05 F4 E2 FD 04 B5 A3 0F FC 44 92 CB 32 E6 1B B9 B1 2E 01 B0 56 53 36
  D2 D1 50 3D DE 5B 2E 0E 52 FD DF 2F 7B CA 63 50 A4 67 5D 23 17 C0 52 E1 A6 30 7C 2B B6 70 36 5B
  2A 27 69 33 F5 63 7B 36 3F 26 9B A3 ED 7A 53 00 A4 48 B3 50 9E 14 A0 52 DE 7E 10 2B 1B 77 6E`);
const INTRO = fromHex(`
  9E C9 9C D7 0E D3 3C 44 FB 93 03 DC EB 39 B4 2A 19 47 E9 63 4B A2 33 44 16 BF 82 A2 BA 63 55 B6
  3D 9D F2 4B 5F 7B 6A B2 62 1D C2 1B 68 E5 C8 B5 3A 05 90 00 E8 A8 10 3D E2 EC F0 0C B2 ED 4F 6D`);
const OUTRO = fromHex(`
  D6 C0 1C 59 8B C8 B8 CB 46 E1 53 FC 82 8C 75 75 13 E0 45 DF 32 69 3C 75 F0 59 F8 D9 A2 5F B2 17
  E0 80 52 DB EA 89 73 99 75 79 AF CB 2E 80 07 E6 F1 26 E0 03 0A E6 6F F6 41 BF 7E 59 C2 AE 55 FD`);

function* keyStream(key: number): Generator<number, never> {
  let s = key >>> 0;
  let bits = 0;
  for (let v = s; v; v >>>= 1) bits += v & 1;
  const step = () => {
    s = (s ^ (s << 2)) >>> 0;
    s = (s ^ (s >>> 15)) >>> 0;
    s = (s ^ (s << 13)) >>> 0;
  };
  while (bits-- > 0) step();
  for (;;) {
    for (let i = 0; i < 4; i++) yield (s >>> (i * 8)) & 0xff;
    step();
  }
}

export function saveHash(payload: Uint8Array) {
  return new Uint8Array(createHash("sha256").update(INTRO).update(payload).update(OUTRO).digest());
}

export function buildSave(blocks: FBlock[]): Uint8Array {
  const out: number[] = [];
  for (const b of blocks) {
    const ks = keyStream(b.key);
    const next = () => ks.next().value;
    for (let i = 0; i < 4; i++) out.push((b.key >>> (i * 8)) & 0xff);
    out.push(b.type ^ next());
    const u32 = (v: number) => { for (let i = 0; i < 4; i++) out.push(((v >>> (i * 8)) & 0xff) ^ next()); };
    if (b.type === 4) u32(b.data.length);
    if (b.type === 5) {
      u32(b.data.length / TYPE_SIZE[b.sub!]);
      out.push(b.sub! ^ next());
    }
    for (const byte of b.data) out.push(byte ^ next());
  }
  const payload = Uint8Array.from(out);
  for (let i = 0; i < payload.length; i++) payload[i] ^= PAD[i % 127];
  const file = new Uint8Array(payload.length + 32);
  file.set(payload);
  file.set(saveHash(payload), payload.length);
  return file;
}

export function parseSave(file: Uint8Array): FBlock[] {
  const p = file.slice(0, file.length - 32);
  for (let i = 0; i < p.length; i++) p[i] ^= PAD[i % 127];
  const blocks: FBlock[] = [];
  let o = 0;
  while (o < p.length) {
    const key = (p[o] | (p[o + 1] << 8) | (p[o + 2] << 16) | (p[o + 3] << 24)) >>> 0;
    o += 4;
    const ks = keyStream(key);
    const byte = () => p[o++] ^ ks.next().value;
    const u32 = () => (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0;
    const type = byte();
    let len = 0;
    let sub: number | undefined;
    if (type === 4) len = u32();
    else if (type === 5) {
      const n = u32();
      sub = byte();
      len = n * TYPE_SIZE[sub];
    } else if (type > 5) len = TYPE_SIZE[type];
    const data = new Uint8Array(len);
    for (let i = 0; i < len; i++) data[i] = byte();
    blocks.push({ key, type, sub, data });
  }
  return blocks;
}

export const blockOf = (file: Uint8Array, key: number) => parseSave(file).find((b) => b.key === key)!;

export function rehash(file: Uint8Array) {
  file.set(saveHash(file.subarray(0, file.length - 32)), file.length - 32);
  return file;
}

export function noise(len: number, seed: number) {
  const out = new Uint8Array(len);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < len; i++) {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    out[i] = s & 0xff;
  }
  return out;
}

export const obj = (key: number, data: Uint8Array | number): FBlock =>
  ({ key, type: 4, data: typeof data === "number" ? new Uint8Array(data) : data });
export const val = (key: number, type: number, data: number[] | Uint8Array): FBlock =>
  ({ key, type, data: Uint8Array.from(data) });
export const arr = (key: number, sub: number, data: Uint8Array): FBlock => ({ key, type: 5, sub, data });
export const bool = (key: number, on: boolean): FBlock => ({ key, type: on ? 2 : 1, data: new Uint8Array(0) });

export function assortedBlocks(): FBlock[] {
  const out: FBlock[] = [
    bool(0x00000000, false),
    bool(0x00000001, true),
    bool(0xffffffff, true),
    bool(0x7fffffff, false),
    obj(0x00a1b2c3, noise(1, 1)),
    obj(0x10203040, noise(5, 2)),
    obj(0xdeadbeef, noise(127 * 3 + 2, 3)),
    obj(0x5a5a5a5a, new Uint8Array(0)),
    arr(0x0badf00d, 3, Uint8Array.from([0, 1, 2, 1, 0, 0, 1])),
  ];
  for (let type = 8; type <= 17; type++) {
    out.push(val(0x40000000 + type * 0x01010101, type, noise(TYPE_SIZE[type], 10 + type)));
    out.push(arr(0x80000000 + type * 0x00310031, type, noise(TYPE_SIZE[type] * (type - 3), 30 + type)));
  }
  return out;
}

export const sortBlocks = (blocks: FBlock[]) => [...blocks].sort((a, b) => a.key - b.key);

export interface PkShape {
  blockSize: number;
  genderShift: number;
  nick: number;
  moves: number;
  pp: number;
  iv: number;
  version: number;
  language: number;
  otName: number;
  otFriend: number;
  metLoc: number;
  ball: number;
  metLevel: number;
}

export const SHAPE = {
  pk8: { blockSize: 0x50, genderShift: 2, nick: 0x58, moves: 0x72, pp: 0x7a, iv: 0x8c, version: 0xde, language: 0xe2,
    otName: 0xf8, otFriend: 0x112, metLoc: 0x122, ball: 0x124, metLevel: 0x125 },
  pa8: { blockSize: 0x58, genderShift: 2, nick: 0x60, moves: 0x54, pp: 0x5c, iv: 0x94, version: 0xee, language: 0xf2,
    otName: 0x110, otFriend: 0x12a, metLoc: 0x13a, ball: 0x137, metLevel: 0x13d },
  pk9: { blockSize: 0x50, genderShift: 1, nick: 0x58, moves: 0x72, pp: 0x7a, iv: 0x8c, version: 0xce, language: 0xd5,
    otName: 0xf8, otFriend: 0x112, metLoc: 0x122, ball: 0x124, metLevel: 0x125 },
} satisfies Record<string, PkShape>;

export interface PkSpec {
  ec: number;
  pid: number;
  species: number;
  form?: number;
  item?: number;
  tid: number;
  sid: number;
  exp: number;
  ability?: number;
  abilityNum?: number;
  nature?: number;
  gender?: number;
  evs?: number[];
  ivs?: number[];
  moves?: number[];
  pp?: number[];
  nickname: string;
  nicknamed?: boolean;
  ot: string;
  friendship?: number;
  version: number;
  language?: number;
  metLoc?: number;
  ball?: number;
  metLevel?: number;
  otGender?: number;
  tail?: Uint8Array;
}

function w16(d: Uint8Array, o: number, v: number) { d[o] = v & 0xff; d[o + 1] = (v >>> 8) & 0xff; }
function w32(d: Uint8Array, o: number, v: number) { w16(d, o, v & 0xffff); w16(d, o + 2, v >>> 16); }
function text(d: Uint8Array, o: number, s: string) { for (let i = 0; i < s.length; i++) w16(d, o + i * 2, s.charCodeAt(i)); }

export function plainPk(shape: PkShape, p: PkSpec): Uint8Array {
  const stored = 8 + 4 * shape.blockSize;
  const d = new Uint8Array(stored + (p.tail ? 0x10 : 0));
  w32(d, 0, p.ec);
  w16(d, 8, p.species);
  w16(d, 0x0a, p.item ?? 0);
  w16(d, 0x0c, p.tid);
  w16(d, 0x0e, p.sid);
  w32(d, 0x10, p.exp);
  w16(d, 0x14, p.ability ?? 0);
  d[0x16] = p.abilityNum ?? 1;
  w32(d, 0x1c, p.pid);
  d[0x20] = d[0x21] = p.nature ?? 0;
  d[0x22] = (p.gender ?? 0) << shape.genderShift;
  d[0x24] = p.form ?? 0;
  (p.evs ?? []).forEach((v, i) => { d[0x26 + i] = v; });
  text(d, shape.nick, p.nickname);
  (p.moves ?? []).forEach((v, i) => w16(d, shape.moves + i * 2, v));
  (p.pp ?? []).forEach((v, i) => { d[shape.pp + i] = v; });
  let iv = 0;
  (p.ivs ?? [0, 0, 0, 0, 0, 0]).forEach((v, i) => { iv |= v << (i * 5); });
  if (p.nicknamed) iv |= 1 << 31;
  w32(d, shape.iv, iv >>> 0);
  d[shape.version] = p.version;
  d[shape.language] = p.language ?? 2;
  text(d, shape.otName, p.ot);
  d[shape.otFriend] = p.friendship ?? 50;
  w16(d, shape.metLoc, p.metLoc ?? 0);
  d[shape.ball] = p.ball ?? 4;
  d[shape.metLevel] = (p.metLevel ?? 1) | ((p.otGender ?? 0) << 7);
  let sum = 0;
  for (let i = 8; i < stored; i += 2) sum = (sum + (d[i] | (d[i + 1] << 8))) & 0xffff;
  w16(d, 6, sum);
  if (p.tail) d.set(p.tail, stored);
  return d;
}

const ORDERS: number[][] = [];
(function permute(rest: number[], done: number[]) {
  if (!rest.length) ORDERS.push(done);
  rest.forEach((b, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...done, b]));
})([0, 1, 2, 3], []);

function lcg(d: Uint8Array, from: number, to: number, seed: number) {
  let s = BigInt(seed >>> 0);
  for (let i = from; i < to; i += 2) {
    s = (s * 0x41c64e6dn + 0x6073n) & 0xffffffffn;
    const k = Number(s >> 16n) & 0xffff;
    d[i] ^= k & 0xff;
    d[i + 1] ^= k >> 8;
  }
}

export function encryptPlain(plain: Uint8Array, blockSize: number): Uint8Array {
  const stored = 8 + 4 * blockSize;
  const ec = (plain[0] | (plain[1] << 8) | (plain[2] << 16) | (plain[3] << 24)) >>> 0;
  const order = ORDERS[((ec >>> 13) & 31) % 24];
  const out = plain.slice();
  for (let pos = 0; pos < 4; pos++) {
    const from = 8 + order[pos] * blockSize;
    out.set(plain.subarray(from, from + blockSize), 8 + pos * blockSize);
  }
  lcg(out, 8, stored, ec);
  if (out.length > stored) lcg(out, stored, out.length, ec);
  return out;
}

export const makePk = (shape: PkShape, p: PkSpec) => encryptPlain(plainPk(shape, p), shape.blockSize);

export const blankSlot = (blockSize: number, withTail: boolean) =>
  encryptPlain(new Uint8Array(8 + 4 * blockSize + (withTail ? 0x10 : 0)), blockSize);

export const ecFor = (sv: number, salt = 0x1234) => (((salt * 0x9e3779b1) & ~(31 << 13)) | (sv << 13)) >>> 0;

export function fill(target: Uint8Array, piece: Uint8Array, slotSize: number, count: number) {
  for (let i = 0; i < count; i++) target.set(piece, i * slotSize);
}

export function utf16(s: string, bytes: number) {
  const out = new Uint8Array(bytes);
  text(out, 0, s);
  return out;
}
