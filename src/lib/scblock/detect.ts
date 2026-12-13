import { HASH_SIZE, hashValid, PAD } from "./crypto";
import { T, typeSize } from "./block";
import { XorShift32 } from "./xorshift";

export const KEY = {
  box: 0x0d66012c,
  boxLA: 0x47e1ceab,
  party8: 0x2985fe5d,
  party9: 0x3aa1a9ad,
  dexZA: 0x2d87be5c,
} as const;

const MIN_SIZE = 0x50000;
const MAX_SIZE = 0x1000000;

export interface Probe {
  sizes: Map<number, number>;
}

const cache = new WeakMap<Uint8Array, Probe | null>();

function walk(file: Uint8Array): Probe | null {
  const end = file.length - HASH_SIZE;
  const wanted = new Set<number>(Object.values(KEY));
  const sizes = new Map<number, number>();
  const at = (i: number) => file[i] ^ PAD[i % 127];
  const u32 = (i: number) => (at(i) | (at(i + 1) << 8) | (at(i + 2) << 16) | (at(i + 3) << 24)) >>> 0;
  let o = 0;
  while (o < end) {
    if (o + 5 > end) return null;
    const key = u32(o);
    const xs = new XorShift32(key);
    const type = at(o + 4) ^ xs.next();
    o += 5;
    let len: number;
    if (type === T.Bool1 || type === T.Bool2 || type === T.Bool3) {
      len = 0;
    } else if (type === T.Object) {
      if (o + 4 > end) return null;
      len = (u32(o) ^ xs.next32()) >>> 0;
      o += 4;
    } else if (type === T.Array) {
      if (o + 5 > end) return null;
      const count = (u32(o) ^ xs.next32()) >>> 0;
      const size = typeSize(at(o + 4) ^ xs.next());
      o += 5;
      if (size < 0) return null;
      len = count * size;
    } else {
      len = typeSize(type);
      if (len < 0) return null;
    }
    if (len > end - o) return null;
    if (wanted.has(key) && !sizes.has(key)) sizes.set(key, len);
    o += len;
  }
  return { sizes };
}

export function probe(file: Uint8Array): Probe | null {
  const hit = cache.get(file);
  if (hit !== undefined) return hit;
  let result: Probe | null = null;
  if (file.length >= MIN_SIZE && file.length <= MAX_SIZE) {
    result = walk(file);
    if (result && !hashValid(file)) result = null;
  }
  cache.set(file, result);
  return result;
}
