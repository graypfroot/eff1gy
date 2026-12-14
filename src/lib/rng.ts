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
