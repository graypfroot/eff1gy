import { createCipheriv, createDecipheriv, createHash, createPublicKey, publicEncrypt, constants } from "node:crypto";
import { blankSave, crcUsb, lay, sumBlocks, w16, type Shape } from "./fixtures-n3ds";

export type Kind7 = "SM" | "USUM";

const LENGTHS: Record<Kind7, number[]> = {
  SM: [
    0xde0, 0x7c, 0x14, 0xc0, 0x61c, 0xe00, 0xf78, 0x228, 0x104, 0x200, 0x20, 0x4, 0x58, 0x5e6, 0x36600, 0x572c, 0x8,
    0x1080, 0x1a08, 0x6408, 0x6408, 0x3998, 0x100, 0x100, 0x10528, 0x204, 0xb60, 0x3f50, 0x358, 0x728, 0x200, 0x718,
    0x1fc, 0x200, 0x120, 0x1c8, 0x200,
  ],
  USUM: [
    0xe28, 0x7c, 0x14, 0xc0, 0x61c, 0xe00, 0xf78, 0x228, 0x30c, 0x1fc, 0x4c, 0x4, 0x58, 0x5e6, 0x36600, 0x572c, 0x8,
    0x1218, 0x1a08, 0x6408, 0x6408, 0x3998, 0x100, 0x100, 0x10528, 0x204, 0xb60, 0x3f50, 0x358, 0x728, 0x200, 0x718,
    0x1fc, 0x200, 0x120, 0x1c8, 0x200, 0x39c, 0x400,
  ],
};

export const SHAPE7: Record<Kind7, Shape> = {
  SM: {
    size: 0x6be00, blocks: lay(LENGTHS.SM), crc: crcUsb, items: 0,
    party: 0x1400, boxes: 0x4e00, boxCount: 32, boxNames: 0x4800, currentBox: 0x4800 + 0x5e3,
    status: 0x1200, language: 0x1200 + 0x35, trainerName: 0x1200 + 0x38, money: 0x4000 + 4, playTime: 0x40c00,
    version: 30,
  },
  USUM: {
    size: 0x6cc00, blocks: lay(LENGTHS.USUM), crc: crcUsb, items: 0,
    party: 0x1600, boxes: 0x5200, boxCount: 32, boxNames: 0x4c00, currentBox: 0x4c00 + 0x5e3,
    status: 0x1400, language: 0x1400 + 0x35, trainerName: 0x1400 + 0x38, money: 0x4400 + 4, playTime: 0x41000,
    version: 33,
  },
};

export const SIGNATURE7: Record<Kind7, { at: number; table: number }> = {
  SM: { at: 0x6ba00 + 0x100, table: 0x140 },
  USUM: { at: 0x6c000 + 0x100, table: 0x150 },
};

export const POCKETS7: Record<Kind7, number[]> = {
  SM: [0x000, 0xb48, 0x998, 0xc48, 0x6b8, 0xd68],
  USUM: [0x000, 0xb74, 0x9c4, 0xc64, 0x6ac, 0xd70, 0xdfc],
};

export const TEAMS7 = 0x4c4;

const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (b) => parseInt(b, 16));

const DER = hex(
  "307c300d06092a864886f70d0101010500036b003068026100b61e192091f90a8f76a6eaaa9a3ce58c863f39ae253f037816f5975854e07a9a" +
  "456601e7c94c29759fe155c064eddfa111443f81ef1a428cf6cd32f9dac9d48e94cfb3f690120e8e6b9111addaf11e7c96208c37c0143ff2bf" +
  "3d7e831141a9730203010001");
const PRIVATE = BigInt("0x" +
  "00775455668fff3cba3026c2d0b26b8085895958341157aeb03b6b0495ee57803e2186eb6cb2eb62a71df18a3c9c657907" +
  "7670961b3a6102dabe5a194ab58c3250aed597fc78978a326db1d7b28dcccb2a3e014edbd397ad33b8f28cd525054251");
const MODULUS = BigInt("0x" + Buffer.from(DER.subarray(0x19, 0x79)).toString("hex"));

const sha = (name: string, ...parts: Uint8Array[]) => {
  const h = createHash(name);
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
};

function ecb(key: Uint8Array, block: Uint8Array, decrypt = false) {
  const c = (decrypt ? createDecipheriv : createCipheriv)("aes-128-ecb", key, null);
  c.setAutoPadding(false);
  return new Uint8Array(Buffer.concat([c.update(block), c.final()]));
}

const xor = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i]);

function shiftLeft(t: Uint8Array) {
  const n = (BigInt("0x" + Buffer.from(t).toString("hex")) << 1n) & ((1n << 128n) - 1n);
  const out = hex(n.toString(16).padStart(32, "0"));
  if (t[0] & 0x80) out[15] ^= 0x87;
  return out;
}

function power(base: bigint, exp: bigint, mod: bigint) {
  let r = 1n;
  for (base %= mod; exp > 0n; exp >>= 1n, base = (base * base) % mod) if (exp & 1n) r = (r * base) % mod;
  return r;
}

export function sign7(table: Uint8Array): Uint8Array {
  const out = new Uint8Array(0x80);
  out.set(sha("sha256", table));
  out.set(sha("sha1", out.subarray(0, 0x78)).subarray(0, 8), 0x78);
  const key = sha("sha1", DER, out.subarray(0, 0x20)).subarray(0, 16);

  const blocks: Uint8Array[] = [];
  for (let i = 0; i < 6; i++) blocks.push(out.slice(0x20 + i * 16, 0x30 + i * 16));
  let prev: Uint8Array = new Uint8Array(16);
  for (let i = 0; i < 6; i++) prev = blocks[i] = ecb(key, xor(blocks[i], prev));
  const mask = shiftLeft(xor(blocks[5], blocks[0]));
  for (let i = 0; i < 6; i++) blocks[i] = xor(blocks[i], mask);
  let after: Uint8Array = new Uint8Array(16);
  for (let i = 5; i >= 0; i--) {
    const plain = blocks[i];
    blocks[i] = xor(ecb(key, plain), after);
    after = plain;
  }
  blocks[0][0] &= 0x7f;
  const message = BigInt("0x" + Buffer.concat(blocks).toString("hex"));
  out.set(hex(power(message, PRIVATE, MODULUS).toString(16).padStart(0xc0, "0")), 0x20);
  return out;
}

export function verify7(block: Uint8Array, table: Uint8Array): boolean {
  if (!sha("sha256", table).every((b, i) => b === block[i])) return false;
  const key = createPublicKey({ key: Buffer.from(DER), format: "der", type: "spki" });
  let opened: Uint8Array;
  try {
    opened = new Uint8Array(publicEncrypt({ key, padding: constants.RSA_NO_PADDING }, block.subarray(0x20, 0x80)));
  } catch {
    return false;
  }
  const aes = sha("sha1", DER, block.subarray(0, 0x20)).subarray(0, 16);
  for (const top of [0, 0x80]) {
    const blocks: Uint8Array[] = [];
    for (let i = 0; i < 6; i++) blocks.push(opened.slice(i * 16, i * 16 + 16));
    blocks[0][0] |= top;
    let after: Uint8Array = new Uint8Array(16);
    for (let i = 5; i >= 0; i--) after = blocks[i] = ecb(aes, xor(blocks[i], after), true);
    const mask = shiftLeft(xor(blocks[0], blocks[5]));
    for (let i = 0; i < 6; i++) blocks[i] = xor(blocks[i], mask);
    let prev: Uint8Array = new Uint8Array(16);
    for (let i = 0; i < 6; i++) {
      const cipher = blocks[i];
      blocks[i] = xor(ecb(aes, cipher, true), prev);
      prev = cipher;
    }
    const message = new Uint8Array(0x80);
    message.set(block.subarray(0, 0x20));
    message.set(Buffer.concat(blocks), 0x20);
    if (sha("sha1", message.subarray(0, 0x78)).subarray(0, 8).every((b, i) => b === message[0x78 + i])) return true;
  }
  return false;
}

export function seal7(file: Uint8Array, kind: Kind7) {
  const shape = SHAPE7[kind];
  const sig = SIGNATURE7[kind];
  const [start] = shape.blocks[36];
  sumBlocks(file, shape, [36, sig.at - start, sig.at - start + 0x80]);
  const footer = shape.size - 0x200;
  file.set(sign7(file.subarray(footer, footer + sig.table)), sig.at);
  return file;
}

export function signatureOk7(file: Uint8Array, kind: Kind7) {
  const sig = SIGNATURE7[kind];
  const footer = file.length - 0x200;
  return verify7(file.subarray(sig.at, sig.at + 0x80), file.subarray(footer, footer + sig.table));
}

export function blankGen7(kind: Kind7): Uint8Array {
  const shape = SHAPE7[kind];
  const file = blankSave(shape, kind === "SM" ? 7 : 77);
  for (let i = 0; i < 36; i++) w16(file, shape.boxNames + TEAMS7 + i * 2, 0xffff);
  return seal7(file, kind);
}
