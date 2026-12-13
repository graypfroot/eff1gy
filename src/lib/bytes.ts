export const u8 = (d: Uint8Array, o: number) => d[o];

export const u16le = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
export const u32le = (d: Uint8Array, o: number) =>
  (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
export const u16be = (d: Uint8Array, o: number) => (d[o] << 8) | d[o + 1];
export const u24be = (d: Uint8Array, o: number) => (d[o] << 16) | (d[o + 1] << 8) | d[o + 2];

export function w16le(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
}
export function w32le(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
  d[o + 2] = (v >>> 16) & 0xff;
  d[o + 3] = (v >>> 24) & 0xff;
}
export function w16be(d: Uint8Array, o: number, v: number) {
  d[o] = (v >>> 8) & 0xff;
  d[o + 1] = v & 0xff;
}
export function w24be(d: Uint8Array, o: number, v: number) {
  d[o] = (v >>> 16) & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
  d[o + 2] = v & 0xff;
}

export function bcd(d: Uint8Array, o: number, len: number) {
  let v = 0;
  for (let i = 0; i < len; i++) v = v * 100 + (d[o + i] >> 4) * 10 + (d[o + i] & 0xf);
  return v;
}
export function wbcd(d: Uint8Array, o: number, len: number, v: number) {
  for (let i = len - 1; i >= 0; i--) {
    const two = v % 100;
    d[o + i] = (Math.floor(two / 10) << 4) | (two % 10);
    v = Math.floor(v / 100);
  }
}

export const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.trunc(v))) : lo;

export function same(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const isZero = (d: Uint8Array) => d.every((b) => b === 0);

export function padded(file: Uint8Array, size: number) {
  if (file.length !== size * 2) return false;
  const tail = file.subarray(size);
  return tail.every((b) => b === 0xff) || tail.every((b) => b === 0);
}

export function rand32() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}
