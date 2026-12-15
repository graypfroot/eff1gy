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
  const picks: { addr: string; ram: Uint8Array; score: number }[] = [];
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
      picks.push({ addr: addHex(f.addr, base), ram: f.bytes.slice(base, base + slots * stride), score });
    }
  }
  const total = want.length || slots;
  const good = picks.filter((p) => p.score * 2 >= total).sort((a, b) => b.score - a.score);
  if (!good.length) return { error: "The boxes in the game don't match this save. Save in the game, open that save in Eff1gy, then go live again." };
  const best = good[0];
  const copies = good.filter((p) => same(p.ram, 0, best.ram, 0, best.ram.length));
  if (good.some((p) => p.score === best.score && !copies.includes(p))) return { error: "The game has more than one set of boxes in memory and they don't agree, so nothing was touched." };
  return { targets: [...new Set(copies.map((p) => p.addr))], ram: best.ram, matched: best.score, filled: want.length };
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
