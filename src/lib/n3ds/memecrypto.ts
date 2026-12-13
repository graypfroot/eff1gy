import { sha1, sha256 } from "../hash";
import { Aes128 } from "./aes";

export const SIGNATURE_SIZE = 0x80;
const RSA_SIZE = 0x60;
const CHUNK = 16;

const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (b) => parseInt(b, 16));

const PUBLIC_DER = hex(
  "307c300d06092a864886f70d0101010500036b003068026100b61e192091f90a8f76a6eaaa9a3ce58c863f39ae253f037816f5975854e07a9a456601e7c94c" +
  "29759fe155c064eddfa111443f81ef1a428cf6cd32f9dac9d48e94cfb3f690120e8e6b9111addaf11e7c96208c37c0143ff2bf3d7e831141a9730203010001");
const PRIVATE_EXPONENT = hex(
  "00775455668fff3cba3026c2d0b26b8085895958341157aeb03b6b0495ee57803e2186eb6cb2eb62a71df18a3c9c657907" +
  "7670961b3a6102dabe5a194ab58c3250aed597fc78978a326db1d7b28dcccb2a3e014edbd397ad33b8f28cd525054251");

const toBig = (d: Uint8Array) => d.reduce((n, b) => (n << 8n) | BigInt(b), 0n);

function fromBig(n: bigint, len: number) {
  const out = new Uint8Array(len);
  for (let i = len - 1; i >= 0; i--, n >>= 8n) out[i] = Number(n & 0xffn);
  return out;
}

const N = toBig(PUBLIC_DER.subarray(0x18, 0x18 + 0x61));
const E = toBig(PUBLIC_DER.subarray(0x7b, 0x7e));
const D = toBig(PRIVATE_EXPONENT);

function modPow(base: bigint, exp: bigint, mod: bigint) {
  let result = 1n;
  base %= mod;
  for (; exp > 0n; exp >>= 1n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
  }
  return result;
}

function xor(a: Uint8Array, b: Uint8Array) {
  for (let i = 0; i < CHUNK; i++) a[i] ^= b[i];
}

const aesFor = (payload: Uint8Array) => {
  const seed = new Uint8Array(PUBLIC_DER.length + payload.length);
  seed.set(PUBLIC_DER);
  seed.set(payload, PUBLIC_DER.length);
  return new Aes128(sha1(seed).subarray(0, CHUNK));
};

function subkey(t: Uint8Array) {
  const out = new Uint8Array(CHUNK);
  for (let i = 0; i < CHUNK; i++) out[i] = ((t[i] << 1) | (i + 1 < CHUNK ? t[i + 1] >> 7 : 0)) & 0xff;
  if (t[0] & 0x80) out[CHUNK - 1] ^= 0x87;
  return out;
}

function aesEncrypt(sig: Uint8Array, aes: Aes128) {
  let prev: Uint8Array = new Uint8Array(CHUNK);
  for (let i = 0; i < sig.length; i += CHUNK) {
    const block = sig.subarray(i, i + CHUNK);
    xor(block, prev);
    block.set(aes.encrypt(block));
    prev = block.slice();
  }
  xor(prev, sig.subarray(0, CHUNK));
  const mask = subkey(prev);
  for (let i = 0; i < sig.length; i += CHUNK) xor(sig.subarray(i, i + CHUNK), mask);

  prev = new Uint8Array(CHUNK);
  for (let i = sig.length - CHUNK; i >= 0; i -= CHUNK) {
    const block = sig.subarray(i, i + CHUNK);
    const before = block.slice();
    block.set(aes.encrypt(block));
    xor(block, prev);
    prev = before;
  }
}

function aesDecrypt(sig: Uint8Array, aes: Aes128) {
  let temp: Uint8Array = new Uint8Array(CHUNK);
  for (let i = sig.length - CHUNK; i >= 0; i -= CHUNK) {
    const block = sig.subarray(i, i + CHUNK);
    xor(temp, block);
    temp = aes.decrypt(temp);
    block.set(temp);
  }
  xor(temp, sig.subarray(sig.length - CHUNK));
  const mask = subkey(temp);
  for (let i = 0; i < sig.length; i += CHUNK) xor(sig.subarray(i, i + CHUNK), mask);

  let prev: Uint8Array = new Uint8Array(CHUNK);
  for (let i = 0; i < sig.length; i += CHUNK) {
    const block = sig.subarray(i, i + CHUNK);
    const before = block.slice();
    block.set(aes.decrypt(block));
    xor(block, prev);
    prev = before;
  }
}

export function signMeme(data: Uint8Array) {
  if (data.length < RSA_SIZE) throw new Error("Message too short to sign");
  const split = data.length - RSA_SIZE;
  data.set(sha1(data.subarray(0, data.length - 8)).subarray(0, 8), data.length - 8);
  const sig = data.subarray(split);
  aesEncrypt(sig, aesFor(data.subarray(0, split)));
  sig[0] &= 0x7f;
  sig.set(fromBig(modPow(toBig(sig), D, N), RSA_SIZE));
}

export function verifyMeme(data: Uint8Array): Uint8Array | null {
  if (data.length < RSA_SIZE) return null;
  const split = data.length - RSA_SIZE;
  const value = toBig(data.subarray(split));
  if (value >= N) return null;
  const opened = fromBig(modPow(value, E, N), RSA_SIZE);
  for (const top of [0, 0x80]) {
    const out = data.slice();
    out.set(opened, split);
    out[split] |= top;
    aesDecrypt(out.subarray(split), aesFor(out.subarray(0, split)));
    const tag = sha1(out.subarray(0, out.length - 8));
    if (out.subarray(out.length - 8).every((b, i) => b === tag[i])) return out;
  }
  return null;
}

export function signTable(table: Uint8Array): Uint8Array {
  const out = new Uint8Array(SIGNATURE_SIZE);
  out.set(sha256(table));
  signMeme(out);
  return out;
}

export function verifyTable(block: Uint8Array, table: Uint8Array) {
  const hash = sha256(table);
  if (!block.subarray(0, hash.length).every((b, i) => b === hash[i])) return false;
  return verifyMeme(block.subarray(0, SIGNATURE_SIZE)) !== null;
}
