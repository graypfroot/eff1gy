import { sha256 } from "../hash";

export const HASH_SIZE = 32;

const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (b) => parseInt(b, 16));

const INTRO = hex(
  "9ec99cd70ed33c44fb9303dceb39b42a1947e9634ba2334416bf82a2ba6355b6" +
  "3d9df24b5f7b6ab2621dc21b68e5c8b53a059000e8a8103de2ecf00cb2ed4f6d");

const OUTRO = hex(
  "d6c01c598bc8b8cb46e153fc828c757513e045df32693c75f059f8d9a25fb217" +
  "e08052dbea8973997579afcb2e8007e6f126e0030ae66ff641bf7e59c2ae55fd");

export const PAD = hex(
  "a092d10607db32a1ae01f5c51e844fe353ca37f4a7b04da018b7c297da5f532b" +
  "75fa4816f8d48a6f6105f4e2fd04b5a30ffc4492cb32e61bb9b12e01b0565336" +
  "d2d1503dde5b2e0e52fddf2f7bca6350a4675d2317c052e1a6307c2bb670365b" +
  "2a276933f5637b363f269ba3ed7a5300a448b3509e14a052de7e102b1b776e");

export function xorpad(data: Uint8Array) {
  const n = PAD.length;
  for (let i = 0, k = 0; i < data.length; i++) {
    data[i] ^= PAD[k];
    if (++k === n) k = 0;
  }
}

export function saveHash(payload: Uint8Array): Uint8Array {
  const buf = new Uint8Array(INTRO.length + payload.length + OUTRO.length);
  buf.set(INTRO);
  buf.set(payload, INTRO.length);
  buf.set(OUTRO, INTRO.length + payload.length);
  return sha256(buf);
}

export function hashValid(file: Uint8Array) {
  if (file.length <= HASH_SIZE) return false;
  const end = file.length - HASH_SIZE;
  const want = saveHash(file.subarray(0, end));
  for (let i = 0; i < HASH_SIZE; i++) if (file[end + i] !== want[i]) return false;
  return true;
}
