import { u16le, u32le, w16le } from "../bytes";

export const BOX_SIZE = 0xe8;
export const PARTY_SIZE = 0x104;
const HEADER = 8;
const BLOCK = 56;

const ORDERS = [
  "0123", "0132", "0213", "0312", "0231", "0321", "1023", "1032", "2013", "3012", "2031", "3021",
  "1203", "1302", "2103", "3102", "2301", "3201", "1230", "1320", "2130", "3120", "2310", "3210",
].map((o) => [...o].map(Number));

export const shuffleOf = (ec: number) => ((ec >>> 13) & 31) % 24;

function keystream(d: Uint8Array, from: number, to: number, seed: number) {
  for (let i = from; i + 1 < to; i += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    w16le(d, i, u16le(d, i) ^ (seed >>> 16));
  }
}

export function decrypt67(stored: Uint8Array): Uint8Array {
  const ec = u32le(stored, 0);
  const work = stored.slice();
  keystream(work, HEADER, BOX_SIZE, ec);
  if (work.length > BOX_SIZE) keystream(work, BOX_SIZE, work.length, ec);
  const out = work.slice();
  const order = ORDERS[shuffleOf(ec)];
  for (let i = 0; i < 4; i++) {
    const src = HEADER + order[i] * BLOCK;
    out.set(work.subarray(src, src + BLOCK), HEADER + i * BLOCK);
  }
  return out;
}

export function encrypt67(plain: Uint8Array): Uint8Array {
  const ec = u32le(plain, 0);
  const out = plain.slice();
  const order = ORDERS[shuffleOf(ec)];
  for (let i = 0; i < 4; i++) {
    const src = HEADER + i * BLOCK;
    out.set(plain.subarray(src, src + BLOCK), HEADER + order[i] * BLOCK);
  }
  keystream(out, HEADER, BOX_SIZE, ec);
  if (out.length > BOX_SIZE) keystream(out, BOX_SIZE, out.length, ec);
  return out;
}

export function cryptTail(tail: Uint8Array, ec: number): Uint8Array {
  const out = tail.slice();
  keystream(out, 0, out.length, ec);
  return out;
}

export function checksum67(plain: Uint8Array) {
  let s = 0;
  for (let i = HEADER; i < BOX_SIZE; i += 2) s = (s + u16le(plain, i)) & 0xffff;
  return s;
}

export const emptySlot = (party: boolean) => encrypt67(new Uint8Array(party ? PARTY_SIZE : BOX_SIZE));
