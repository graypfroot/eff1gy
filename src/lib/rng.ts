const MUL = 0x41c64e6d;
const ADD = 0x6073;
const next = (s: number) => (Math.imul(s, MUL) + ADD) >>> 0;

const ivHalf = (ivs: number[], at: number) => (ivs[at] & 31) | ((ivs[at + 1] & 31) << 5) | ((ivs[at + 2] & 31) << 10);

export function pidIvMethod(pid: number, ivs: number[]): number {
  const lo = pid & 0xffff;
  const hi = pid >>> 16;
  const a = ivHalf(ivs, 0);
  const b = ivHalf(ivs, 3);
  for (let x = 0; x < 0x10000; x++) {
    const s1 = ((lo << 16) | x) >>> 0;
    const s2 = next(s1);
    const s3 = next(s2);
    const s4 = next(s3);
    const s5 = next(s4);
    const r3 = (s3 >>> 16) & 0x7fff;
    const r4 = (s4 >>> 16) & 0x7fff;
    const r5 = (s5 >>> 16) & 0x7fff;
    if (s2 >>> 16 === hi) {
      if (r3 === a && r4 === b) return 1;
      if (r4 === a && r5 === b) return 2;
      if (r3 === a && r5 === b) return 4;
    }
    // a twitch plays emerald oddish broke the first version of this lmao
    if (s3 >>> 16 === hi && r4 === a && r5 === b) return 3;
  }
  return 0;
}

export function rollMethod1(accept: (pid: number) => boolean, seed: number): { pid: number; ivs: number[] } | null {
  let s = seed >>> 0;
  for (let i = 0; i < 20_000_000; i++) {
    const s1 = next(s);
    const s2 = next(s1);
    const pid = (((s2 >>> 16) << 16) | (s1 >>> 16)) >>> 0;
    if (accept(pid)) {
      const s3 = next(s2);
      const s4 = next(s3);
      const a = (s3 >>> 16) & 0x7fff;
      const b = (s4 >>> 16) & 0x7fff;
      return { pid, ivs: [a & 31, (a >> 5) & 31, (a >> 10) & 31, b & 31, (b >> 5) & 31, (b >> 10) & 31] };
    }
    s = s1;
  }
  return null;
}

// same thing, but looks at a lot of them and takes the one with the lowest score
export function bestMethod1(accept: (pid: number) => boolean, seed: number, score: (ivs: number[]) => number, looks = 12_000_000) {
  let s = seed >>> 0;
  let best: { pid: number; ivs: number[] } | null = null;
  let low = Infinity;
  for (let i = 0; i < looks && low > 0; i++) {
    const s1 = next(s);
    const s2 = next(s1);
    const pid = ((s2 & 0xffff0000) | (s1 >>> 16)) >>> 0;
    if (accept(pid)) {
      const s3 = next(s2);
      const a = s3 >>> 16;
      const b = next(s3) >>> 16;
      const ivs = [a & 31, (a >> 5) & 31, (a >> 10) & 31, b & 31, (b >> 5) & 31, (b >> 10) & 31];
      const n = score(ivs);
      if (n < low) {
        low = n;
        best = { pid, ivs };
      }
    }
    s = s1;
  }
  return best ?? rollMethod1(accept, s);
}

const REV_MUL = 0xeeb9eb65;
const REV_ADD = 0x0a3561a1;
const back = (s: number) => (Math.imul(s, REV_MUL) + REV_ADD) >>> 0;

// cute charm picks the gender first, so the pid is nothing but the nature plus a little offset
export const cuteCharm = (pid: number) => pid >>> 8 === 0;

// poke radar chains build a shiny pid out of 15 rolls, one bit at a time, and the ivs come right after
export function chainedShiny(pid: number, ivs: number[], id: number) {
  const a = ivHalf(ivs, 0);
  const b = ivHalf(ivs, 3);
  for (const top of [0, 0x80000000]) {
    for (let x = 0; x < 0x10000; x++) {
      const first = (top | (a << 16) | x) >>> 0;
      if (((next(first) >>> 16) & 0x7fff) !== b) continue;
      const rolls = new Array<number>(15);
      let s = first;
      for (let i = 14; i >= 0; i--) {
        s = back(s);
        rolls[i] = s >>> 16;
      }
      let low = rolls[0] & 7;
      for (let k = 0; k < 13; k++) low |= (rolls[2 + k] & 1) << (3 + k);
      const high = ((low ^ id) & 0xfff8) | (rolls[1] & 7);
      if (((high << 16) | low) >>> 0 === pid) return true;
    }
  }
  return false;
}

const cube = (s: number) => (Math.imul(s, 0x343fd) + 0x269ec3) >>> 0;
const join = (a: number, b: number) => ((a & 0xffff0000) | (b >>> 16)) >>> 0;

// colosseum and xd roll on their own numbers: two for the ivs, one for the ability, then the pid.
// a pid they don't like gets thrown out and only that part is rolled again
export function cubePattern(pid: number, ivs: number[]) {
  const a = ivHalf(ivs, 0);
  const b = ivHalf(ivs, 3);
  for (const top of [0, 0x80000000]) {
    for (let x = 0; x < 0x10000; x++) {
      let s = cube((top | (a << 16) | x) >>> 0);
      if (((s >>> 16) & 0x7fff) !== b) continue;
      s = cube(s);
      for (let tries = 0; tries < 50; tries++) {
        const hi = cube(s);
        s = cube(hi);
        if (join(hi, s) === pid) return true;
      }
    }
  }
  return false;
}

export function rollCube(accept: (pid: number) => boolean, seed: number, score: (ivs: number[]) => number = () => 0, looks = 12_000_000) {
  let s = seed >>> 0;
  let best: { pid: number; ivs: number[] } | null = null;
  let low = Infinity;
  for (let i = 0; i < looks || !best; i++) {
    if (i > 40_000_000 || low <= 0) break;
    const s1 = cube(s);
    const s2 = cube(s1);
    const s4 = cube(cube(s2));
    const pid = join(s4, cube(s4));
    if (accept(pid)) {
      const a = s1 >>> 16;
      const b = s2 >>> 16;
      const ivs = [a & 31, (a >> 5) & 31, (a >> 10) & 31, b & 31, (b >> 5) & 31, (b >> 10) & 31];
      const n = score(ivs);
      if (n < low) {
        low = n;
        best = { pid, ivs };
      }
    }
    s = s1;
  }
  return best;
}

const GIFT_SPOTS5: [number, number][] = [
  [4, 5], [117, 5], [32, 10], [7, 25], [62, 15], [45, 50], [39, 70], [72, 25], [8, 10], [10, 25], [19, 30], [147, 60], [68, 5], [122, 1], [77, 25], [94, 30],
];
const ROAMERS5 = [641, 642, 380, 381];

// gamefreak meant this to bump the shiny odds and got the operator precedence wrong, so wild gen 5 pids all carry this bit
export function gen5PidOk(m: { pid: number; tid: number; sid: number }) {
  return ((m.pid >>> 31) & 1) === ((m.tid ^ m.sid ^ m.pid) & 1);
}

export function gen5PidChecked(m: { metLocation: number; metLevel: number; species: number; x: Record<string, number> }) {
  if (m.x.hiddenAbility || m.x.nSparkle || m.metLocation === 75 || m.metLocation >= 30000) return false;
  if (ROAMERS5.includes(m.species)) return false;
  return !GIFT_SPOTS5.some(([at, lv]) => at === m.metLocation && lv === m.metLevel);
}
