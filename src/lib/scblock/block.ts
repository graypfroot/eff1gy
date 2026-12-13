import { u32le, w32le } from "../bytes";
import { HASH_SIZE, hashValid, saveHash, xorpad } from "./crypto";
import { XorShift32 } from "./xorshift";

export const T = {
  None: 0, Bool1: 1, Bool2: 2, Bool3: 3, Object: 4, Array: 5,
  U8: 8, U16: 9, U32: 10, U64: 11, I8: 12, I16: 13, I32: 14, I64: 15, F32: 16, F64: 17,
} as const;

const SIZES: Record<number, number> = { 3: 1, 8: 1, 9: 2, 10: 4, 11: 8, 12: 1, 13: 2, 14: 4, 15: 8, 16: 4, 17: 8 };

export const typeSize = (type: number) => SIZES[type] ?? -1;

export interface Block {
  key: number;
  type: number;
  sub: number;
  data: Uint8Array;
}

export function readBlocks(plain: Uint8Array): Block[] {
  const blocks: Block[] = [];
  const end = plain.length;
  let o = 0;
  while (o < end) {
    if (o + 5 > end) throw new Error("Truncated block header");
    const key = u32le(plain, o);
    const xs = new XorShift32(key);
    const type = plain[o + 4] ^ xs.next();
    o += 5;
    let sub = 0;
    let len: number;
    if (type === T.Bool1 || type === T.Bool2 || type === T.Bool3) {
      len = 0;
    } else if (type === T.Object) {
      if (o + 4 > end) throw new Error("Truncated block header");
      len = (u32le(plain, o) ^ xs.next32()) >>> 0;
      o += 4;
    } else if (type === T.Array) {
      if (o + 5 > end) throw new Error("Truncated block header");
      const count = (u32le(plain, o) ^ xs.next32()) >>> 0;
      sub = plain[o + 4] ^ xs.next();
      o += 5;
      const size = typeSize(sub);
      if (size < 0) throw new Error(`Unknown array element type ${sub}`);
      len = count * size;
    } else {
      len = typeSize(type);
      if (len < 0) throw new Error(`Unknown block type ${type}`);
    }
    if (len > end - o) throw new Error("Block runs past the end of the save");
    const data = new Uint8Array(len);
    xs.crypt(plain, o, data, 0, len);
    o += len;
    blocks.push({ key, type, sub, data });
  }
  return blocks;
}

export function serializedLength(b: Block) {
  return 5 + (b.type === T.Object ? 4 : b.type === T.Array ? 5 : 0) + b.data.length;
}

export function writeBlocks(blocks: Block[]): Uint8Array {
  let total = 0;
  for (const b of blocks) total += serializedLength(b);
  const out = new Uint8Array(total);
  let o = 0;
  for (const b of blocks) {
    w32le(out, o, b.key);
    const xs = new XorShift32(b.key);
    out[o + 4] = b.type ^ xs.next();
    o += 5;
    if (b.type === T.Object) {
      w32le(out, o, (b.data.length ^ xs.next32()) >>> 0);
      o += 4;
    } else if (b.type === T.Array) {
      w32le(out, o, ((b.data.length / typeSize(b.sub)) ^ xs.next32()) >>> 0);
      out[o + 4] = b.sub ^ xs.next();
      o += 5;
    }
    xs.crypt(b.data, 0, out, o, b.data.length);
    o += b.data.length;
  }
  return out;
}

export function decryptSave(file: Uint8Array): { blocks: Block[]; hashOk: boolean } {
  const hashOk = hashValid(file);
  const plain = file.slice(0, file.length - HASH_SIZE);
  xorpad(plain);
  return { blocks: readBlocks(plain), hashOk };
}

export function encryptSave(blocks: Block[]): Uint8Array {
  const payload = writeBlocks(blocks);
  xorpad(payload);
  const out = new Uint8Array(payload.length + HASH_SIZE);
  out.set(payload);
  out.set(saveHash(payload), payload.length);
  return out;
}

export function indexBlocks(blocks: Block[]) {
  const map = new Map<number, Block>();
  for (const b of blocks) if (!map.has(b.key)) map.set(b.key, b);
  return map;
}
