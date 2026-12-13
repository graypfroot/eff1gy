export function w16(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
}
export function w32(d: Uint8Array, o: number, v: number) {
  w16(d, o, v & 0xffff);
  w16(d, o + 2, v >>> 16);
}
export const r16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
export const r32 = (d: Uint8Array, o: number) => (r16(d, o) | (r16(d, o + 2) << 16)) >>> 0;

export function crc16(d: Uint8Array) {
  let c = 0xffff;
  for (const b of d) {
    c ^= b << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c;
}

export const SAVE_SIZE = 0x80000;
export const BOX_SIZE = 136;

const BLOCK_POSITION = [
  0, 1, 2, 3, 0, 1, 3, 2, 0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 3, 2, 1, 1, 0, 2, 3, 1, 0, 3, 2,
  2, 0, 1, 3, 3, 0, 1, 2, 2, 0, 3, 1, 3, 0, 2, 1, 1, 2, 0, 3, 1, 3, 0, 2, 2, 1, 0, 3, 3, 1, 0, 2,
  2, 3, 0, 1, 3, 2, 0, 1, 1, 2, 3, 0, 1, 3, 2, 0, 2, 1, 3, 0, 3, 1, 2, 0, 2, 3, 1, 0, 3, 2, 1, 0,
];

function lcrng(d: Uint8Array, from: number, to: number, seed: bigint) {
  for (let i = from; i < to; i += 2) {
    seed = (seed * 0x41c64e6dn + 0x6073n) & 0xffffffffn;
    w16(d, i, r16(d, i) ^ Number(seed >> 16n));
  }
}

const shuffleValue = (pid: number) => ((pid >>> 13) & 31) % 24;

export function encryptPk(plain: Uint8Array): Uint8Array {
  const pid = r32(plain, 0);
  const out = plain.slice();
  const sv = shuffleValue(pid);
  for (let block = 0; block < 4; block++) {
    const pos = BLOCK_POSITION[sv * 4 + block];
    out.set(plain.subarray(8 + block * 32, 40 + block * 32), 8 + pos * 32);
  }
  lcrng(out, 8, BOX_SIZE, BigInt(r16(plain, 6)));
  if (out.length > BOX_SIZE) lcrng(out, BOX_SIZE, out.length, BigInt(pid));
  return out;
}

export function decryptPk(stored: Uint8Array): Uint8Array {
  const pid = r32(stored, 0);
  const d = stored.slice();
  lcrng(d, 8, BOX_SIZE, BigInt(r16(stored, 6)));
  if (d.length > BOX_SIZE) lcrng(d, BOX_SIZE, d.length, BigInt(pid));
  const out = d.slice();
  const sv = shuffleValue(pid);
  for (let block = 0; block < 4; block++) {
    const pos = BLOCK_POSITION[sv * 4 + block];
    out.set(d.subarray(8 + pos * 32, 40 + pos * 32), 8 + block * 32);
  }
  return out;
}

export function checksumPk(plain: Uint8Array) {
  let s = 0;
  for (let i = 8; i < BOX_SIZE; i += 2) s = (s + r16(plain, i)) & 0xffff;
  return s;
}

export const blankSlot = (size = BOX_SIZE) => encryptPk(new Uint8Array(size));

export function codes4(text: string): number[] {
  return [...text].map((ch) => {
    const c = ch.charCodeAt(0);
    if (ch >= "0" && ch <= "9") return 0x121 + c - 48;
    if (ch >= "A" && ch <= "Z") return 0x12b + c - 65;
    if (ch >= "a" && ch <= "z") return 0x145 + c - 97;
    if (ch === " ") return 0x1de;
    throw new Error(`no code for ${ch}`);
  });
}

export const codes5 = (text: string) => [...text].map((ch) => ch.charCodeAt(0));

export function putText(d: Uint8Array, o: number, codes: number[]) {
  codes.forEach((c, i) => w16(d, o + i * 2, c));
  w16(d, o + codes.length * 2, 0xffff);
}

export interface PkSpec {
  pid: number;
  species: number;
  item: number;
  tid: number;
  sid: number;
  exp: number;
  friendship: number;
  ability: number;
  markings: number;
  language: number;
  evs: number[];
  contest: number[];
  moves: number[];
  pp: number[];
  ppUps: number[];
  ivs: number[];
  isEgg: boolean;
  isNicknamed: boolean;
  fateful: boolean;
  gender: number;
  form: number;
  byte41: number;
  byte42: number;
  eggLocationExt: number;
  metLocationExt: number;
  nickname: string;
  version: number;
  otName: string;
  eggDate: number[];
  metDate: number[];
  eggLocation: number;
  metLocation: number;
  pokerus: number;
  ball: number;
  metLevel: number;
  otGender: number;
  encounter: number;
  ballHgss: number;
  byte87: number;
}

export const PK_DEFAULTS: PkSpec = {
  pid: 0x12345678, species: 25, item: 0, tid: 12345, sid: 54321, exp: 1000, friendship: 70, ability: 9,
  markings: 0, language: 2, evs: [0, 0, 0, 0, 0, 0], contest: [0, 0, 0, 0, 0, 0], moves: [84, 0, 0, 0],
  pp: [30, 0, 0, 0], ppUps: [0, 0, 0, 0], ivs: [0, 0, 0, 0, 0, 0], isEgg: false, isNicknamed: false,
  fateful: false, gender: 0, form: 0, byte41: 0, byte42: 0, eggLocationExt: 0, metLocationExt: 0,
  nickname: "PIKACHU", version: 10, otName: "ABC", eggDate: [0, 0, 0], metDate: [9, 3, 14], eggLocation: 0,
  metLocation: 16, pokerus: 0, ball: 4, metLevel: 5, otGender: 0, encounter: 0, ballHgss: 0, byte87: 0,
};

export function plainPk(gen: 4 | 5, fields: Partial<PkSpec> = {}): Uint8Array {
  const f = { ...PK_DEFAULTS, ...fields };
  const p = new Uint8Array(BOX_SIZE);
  w32(p, 0x00, f.pid);
  w16(p, 0x08, f.species);
  w16(p, 0x0a, f.item);
  w16(p, 0x0c, f.tid);
  w16(p, 0x0e, f.sid);
  w32(p, 0x10, f.exp);
  p[0x14] = f.friendship;
  p[0x15] = f.ability;
  p[0x16] = f.markings;
  p[0x17] = f.language;
  f.evs.forEach((v, i) => { p[0x18 + i] = v; });
  f.contest.forEach((v, i) => { p[0x1e + i] = v; });
  f.moves.forEach((v, i) => w16(p, 0x28 + i * 2, v));
  f.pp.forEach((v, i) => { p[0x30 + i] = v; });
  f.ppUps.forEach((v, i) => { p[0x34 + i] = v; });
  let iv = 0;
  f.ivs.forEach((v, i) => { iv += v * 2 ** (i * 5); });
  iv += (f.isEgg ? 2 ** 30 : 0) + (f.isNicknamed ? 2 ** 31 : 0);
  w32(p, 0x38, iv);
  p[0x40] = (f.fateful ? 1 : 0) | (f.gender << 1) | (f.form << 3);
  p[0x41] = f.byte41;
  if (gen === 5) p[0x42] = f.byte42;
  if (gen === 4) {
    w16(p, 0x44, f.eggLocationExt);
    w16(p, 0x46, f.metLocationExt);
  }
  const text = gen === 4 ? codes4 : codes5;
  if (gen === 4) p.fill(0xff, 0x48, 0x5e);
  putText(p, 0x48, text(f.nickname));
  p[0x5f] = f.version;
  if (gen === 4) p.fill(0xff, 0x68, 0x78);
  putText(p, 0x68, text(f.otName));
  p.set(f.eggDate, 0x78);
  p.set(f.metDate, 0x7b);
  w16(p, 0x7e, f.eggLocation);
  w16(p, 0x80, f.metLocation);
  p[0x82] = f.pokerus;
  p[0x83] = f.ball;
  p[0x84] = f.metLevel | (f.otGender << 7);
  p[0x85] = f.encounter;
  if (gen === 4) p[0x86] = f.ballHgss;
  else p[0x87] = f.byte87;
  w16(p, 0x06, checksumPk(p));
  return p;
}

export function partyPk(gen: 4 | 5, plain: Uint8Array, level: number, hp: number, stats: number[], status = 0): Uint8Array {
  const out = new Uint8Array(gen === 4 ? 236 : 220);
  out.set(plain);
  w32(out, 0x88, status);
  out[0x8c] = level;
  w16(out, 0x8e, hp);
  stats.forEach((v, i) => w16(out, 0x90 + i * 2, v));
  return out;
}

export interface Placed {
  party?: Uint8Array[];
  boxes?: [box: number, slot: number, stored: Uint8Array][];
}
