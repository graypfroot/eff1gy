import type { SaveFile } from "./model";

export interface LiveLayout {
  stride: number;
  end: number;
  slots: number;
}

export interface LiveBoxes {
  liveLayout(): LiveLayout;
  liveBoxes(): Uint8Array;
  liveLoad(bytes: Uint8Array): void;
}

export const canLive = (s: SaveFile): s is SaveFile & LiveBoxes => typeof (s as Partial<LiveBoxes>).liveBoxes === "function";

export interface Found {
  addr: string;
  bytes: Uint8Array;
}

export type LineUp = { targets: string[]; ram: Uint8Array; matched: number; filled: number } | { error: string };

export const LIVE_MAX = 1024 * 1024;

const filled = (d: Uint8Array, o: number) => (d[o] | d[o + 1] | d[o + 2] | d[o + 3] | d[o + 6] | d[o + 7]) !== 0;

const same = (a: Uint8Array, ao: number, b: Uint8Array, bo: number, n: number) => {
  for (let i = 0; i < n; i++) if (a[ao + i] !== b[bo + i]) return false;
  return true;
};

export const addHex = (addr: string, offset: number) => (BigInt("0x" + addr) + BigInt(offset)).toString(16).toUpperCase();

// the slots that hold something have to mostly match the save, empty ones all look the same so they don't count
export function lineUp(mine: Uint8Array, found: Found[], stride: number, slots: number): LineUp {
  const want = Array.from({ length: slots }, (_, i) => i).filter((i) => filled(mine, i * stride));
  const size = slots * stride;
  const total = want.length || slots;
  const good: { addr: string; at: bigint; ram: Uint8Array; score: number }[] = [];
  for (const f of found) {
    const n = Math.floor(f.bytes.length / stride);
    for (let k = 0; k + slots <= n; k++) {
      const base = k * stride;
      let score = 0;
      if (want.length) {
        for (const i of want) if (same(f.bytes, base + i * stride, mine, i * stride, stride)) score++;
      } else {
        for (let i = 0; i < slots; i++) if (!filled(f.bytes, base + i * stride)) score++;
      }
      if (score * 2 >= total) good.push({ addr: addHex(f.addr, base), at: BigInt("0x" + f.addr) + BigInt(base), ram: f.bytes.subarray(base, base + size), score });
    }
  }
  good.sort((a, b) => b.score - a.score);
  if (!good.length) return { error: "The boxes in the game don't match this save. Save in the game, open that save in Eff1gy, then go live again." };
  if (!want.length && good.length > 1) return { error: "Put at least one Pokémon in a box and save in the game first." };
  const best = good[0];
  const copies = good.filter((p) => same(p.ram, 0, best.ram, 0, size));
  if (good.some((p) => p.score === best.score && !copies.includes(p))) return { error: "The game has more than one set of boxes in memory and they don't agree, so nothing was touched." };
  // two spots that overlap can't both be the boxes, and writing to both would hit the wrong slots
  const span = BigInt(size);
  const targets = [...new Map(copies.map((p) => [p.at, p])).values()];
  if (good.some((p) => targets.some((t) => p.at !== t.at && p.at < t.at + span && t.at < p.at + span))) {
    return { error: "Couldn't tell exactly where the boxes are in the game, so nothing was touched." };
  }
  return { targets: targets.map((p) => p.addr), ram: best.ram.slice(), matched: best.score, filled: want.length };
}

export function changedRanges(before: Uint8Array, after: Uint8Array, stride: number, max = LIVE_MAX) {
  const out: { offset: number; bytes: Uint8Array }[] = [];
  const slots = Math.floor(Math.min(before.length, after.length) / stride);
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    for (let o = start * stride; o < end * stride; o += max - (max % stride)) {
      const stop = Math.min(end * stride, o + max - (max % stride));
      out.push({ offset: o, bytes: after.slice(o, stop) });
    }
    start = -1;
  };
  for (let i = 0; i < slots; i++) {
    const diff = !same(before, i * stride, after, i * stride, stride);
    if (diff && start < 0) start = i;
    if (!diff) flush(i);
  }
  flush(slots);
  return out;
}

const pointsTo = (refs: Uint8Array, addr: number) => {
  for (let p = 0; p + 4 <= refs.length; p += 4) if ((refs[p] | (refs[p + 1] << 8) | (refs[p + 2] << 16) | (refs[p + 3] << 24)) >>> 0 === addr) return true;
  return false;
};

// gba saves sit anywhere in ram and emerald shuffles them around, so look for the slots themselves
export function locate(mem: Uint8Array, memAddr: number, mine: Uint8Array, stride: number, slots: number, refs?: Uint8Array): LineUp {
  const anchors: number[] = [];
  for (let i = 0; i < slots && anchors.length < 3; i++) if (filled(mine, i * stride)) anchors.push(i);
  if (!anchors.length) return { error: "Put at least one Pokémon in a box and save in the game first." };
  const bases = new Set<number>();
  for (const i of anchors) {
    const o = i * stride;
    for (let p = 0; p + stride <= mem.length; p += 4) {
      if (mem[p] !== mine[o] || mem[p + 1] !== mine[o + 1] || mem[p + 2] !== mine[o + 2] || mem[p + 3] !== mine[o + 3]) continue;
      const base = p - o;
      if (base >= 0 && base + slots * stride <= mem.length && same(mem, p, mine, o, stride)) bases.add(base);
    }
  }
  let found = [...bases].map((b) => ({ addr: (memAddr + b).toString(16), bytes: mem.subarray(b, b + slots * stride) }));
  if (refs && found.length > 1) {
    const pointed = found.filter((f) => pointsTo(refs, parseInt(f.addr, 16) - 4));
    if (pointed.length) found = pointed;
  }
  return lineUp(mine, found, stride, slots);
}
