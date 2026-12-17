import { decode3, shuffle } from "../src/lib/gen3";
import { decodeDs, encryptDs } from "../src/lib/ds/pkm";
import { FMT } from "../src/lib/gen4";

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export function pk3(plain: Uint8Array) {
  const raw = new Uint8Array(80);
  raw.set(plain.subarray(0, 80));
  raw.set(shuffle(plain.subarray(32, 80), u32(plain, 0), u32(plain, 4)), 32);
  const m = decode3(raw, false);
  return m && !m.bad ? m : null;
}

export function pk4(bytes: Uint8Array) {
  for (const raw of [bytes, encryptDs(bytes)]) {
    const m = decodeDs(FMT, raw, true);
    if (m && !m.bad) return m;
  }
  return null;
}
export { MODERN } from "../src/lib/ribbons";
export { toNational9 } from "../src/lib/scblock/species9";
