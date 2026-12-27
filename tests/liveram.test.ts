import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { changedRanges, lineUp, locate } from "../src/lib/liveram";
import { canLive } from "../src/lib/liveram";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);

// same rule the switch app uses to spot box slots in memory
function valid(d: Uint8Array, o: number, end: number) {
  if (d[o + 4] | d[o + 5]) return false;
  let seed = (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  let sum = 0;
  for (let i = 8; i < end; i += 2) {
    seed = (Math.imul(seed, 0x41c64e6d) + 0x6073) >>> 0;
    sum = (sum + ((d[o + i] | (d[o + i + 1] << 8)) ^ (seed >>> 16))) & 0xffff;
  }
  return sum === (d[o + 6] | (d[o + 7] << 8));
}

function fill(s: SaveFile, n: number) {
  for (let i = 0; i < n; i++) {
    const m = s.blank();
    s.setSpecies(m, 25 + i);
    s.setLevel(m, 10 + i);
    m.dirty = true;
    s.boxes[Math.floor(i / 30)].slots[i % 30] = m;
  }
}

function memory(...parts: Uint8Array[]) {
  const junk = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 131 + 7) & 0xff);
  const out: Uint8Array[] = [junk(0x1004)];
  for (const p of parts) out.push(p, junk(0x2000));
  const all = new Uint8Array(out.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of out) {
    all.set(p, o);
    o += p.length;
  }
  return all;
}

function scan(mem: Uint8Array, stride: number, end: number, min: number) {
  const runs: { addr: string; count: number; bytes: Uint8Array }[] = [];
  for (let i = 0; i + 3 * stride <= mem.length; i += 4) {
    if (![0, 1, 2].every((k) => valid(mem, i + k * stride, end))) continue;
    let a = i;
    while (a >= stride && valid(mem, a - stride, end)) a -= stride;
    let b = i;
    while (b + stride <= mem.length && valid(mem, b, end)) b += stride;
    const count = (b - a) / stride;
    if (count >= min) runs.push({ addr: (0x80000000 + a).toString(16), count, bytes: mem.slice(a, b) });
    i = b - 4;
  }
  return runs;
}

describe("live box editing", () => {
  it.each(["swsh", "sv", "pla", "za"])("every %s box slot passes the console's check", async (kind) => {
    const s = await open(kind);
    if (!canLive(s)) throw new Error("not live");
    fill(s, 40);
    const { stride, end, slots } = s.liveLayout();
    const boxes = s.liveBoxes();
    expect(boxes.length).toBe(stride * slots);
    for (let i = 0; i < slots; i++) expect(valid(boxes, i * stride, end), `slot ${i}`).toBe(true);
  });

  it("finds the boxes in memory, loads them and only sends what changed", async () => {
    const s = await open("swsh");
    if (!canLive(s)) throw new Error("not live");
    fill(s, 40);
    const { stride, end, slots } = s.liveLayout();
    const game = s.liveBoxes();
    const m = s.blank();
    s.setSpecies(m, 150);
    s.setLevel(m, 70);
    m.dirty = true;
    const other = await open("swsh");
    if (!canLive(other)) throw new Error("not live");
    other.boxes[3].slots[2] = m;
    fill(other, 40);
    game.set(other.liveBoxes().subarray((3 * 30 + 2) * stride, (3 * 30 + 3) * stride), (3 * 30 + 2) * stride);

    const runs = scan(memory(game), stride, end, 30);
    expect(runs.map((r) => r.count)).toEqual([slots]);
    const hit = lineUp(s.liveBoxes(), runs, stride, slots);
    if ("error" in hit) throw new Error(hit.error);
    expect(hit.targets).toEqual([runs[0].addr.toUpperCase()]);
    expect(hit.matched).toBe(40);

    s.liveLoad(hit.ram);
    expect(s.boxes[3].slots[2]?.species).toBe(150);
    expect(s.boxes[0].slots[0]?.species).toBe(25);

    s.setLevel(s.boxes[0].slots[5]!, 50);
    s.boxes[0].slots[5]!.dirty = true;
    const sent = changedRanges(hit.ram, s.liveBoxes(), stride);
    expect(sent.map((r) => [r.offset, r.bytes.length])).toEqual([[5 * stride, stride]]);
    expect(valid(sent[0].bytes, 0, end)).toBe(true);

    const again = await openSave(s.export(), "x.sav");
    expect(again.boxes[0].slots[5]?.level).toBe(50);
    expect(again.boxes[3].slots[2]?.species).toBe(150);
  });

  it("won't go live on someone else's boxes", async () => {
    const a = await open("swsh");
    const b = await open("swsh");
    if (!canLive(a) || !canLive(b)) throw new Error("not live");
    fill(a, 30);
    for (let i = 0; i < 30; i++) {
      const m = b.blank();
      b.setSpecies(m, 400 + i);
      m.dirty = true;
      b.boxes[0].slots[i] = m;
    }
    const { stride, end, slots } = a.liveLayout();
    const runs = scan(memory(b.liveBoxes()), stride, end, 30);
    expect(runs.length).toBe(1);
    expect(lineUp(a.liveBoxes(), runs, stride, slots)).toHaveProperty("error");
  });

  it("writes to both copies when the game keeps two that agree, and refuses when they don't", async () => {
    const s = await open("swsh");
    if (!canLive(s)) throw new Error("not live");
    fill(s, 30);
    const { stride, end, slots } = s.liveLayout();
    const box = s.liveBoxes();
    const two = scan(memory(box, box), stride, end, 30);
    const hit = lineUp(box, two, stride, slots);
    expect("targets" in hit && hit.targets.length).toBe(2);

    const changed = box.slice();
    changed.set(box.subarray(0, stride), 20 * stride);
    const split = scan(memory(box, changed), stride, end, 30);
    expect(lineUp(box, split, stride, slots)).toHaveProperty("targets");
    const tie = box.slice();
    tie.set(box.subarray(stride, 2 * stride), 0);
    const tie2 = box.slice();
    tie2.set(box.subarray(2 * stride, 3 * stride), 0);
    expect(lineUp(box, scan(memory(tie, tie2), stride, end, 30), stride, slots)).toHaveProperty("error");
  });

  it("won't pick between spots one slot apart, empty or full of clones", async () => {
    const s = await open("sv");
    if (!canLive(s)) throw new Error("not live");
    const { stride, slots } = s.liveLayout();
    const empty = s.liveBoxes();
    const longer = (box: Uint8Array) => {
      const run = new Uint8Array(box.length + stride);
      run.set(box);
      run.set(box.subarray(0, stride), box.length);
      return run;
    };
    expect(lineUp(empty, [{ addr: "80001000", bytes: longer(empty) }], stride, slots)).toHaveProperty("error");
    expect(lineUp(empty, [{ addr: "80001000", bytes: empty }], stride, slots)).toHaveProperty("targets");

    const m = s.blank();
    s.setSpecies(m, 25);
    m.dirty = true;
    for (let i = 0; i < slots; i++) s.boxes[Math.floor(i / 30)].slots[i % 30] = m;
    const clones = s.liveBoxes();
    expect(lineUp(clones, [{ addr: "80001000", bytes: longer(clones) }], stride, slots)).toHaveProperty("error");
  });

  it("scores every spot without copying the boxes for each one", async () => {
    const s = await open("sv");
    if (!canLive(s)) throw new Error("not live");
    fill(s, 40);
    const { stride, slots } = s.liveLayout();
    const mine = s.liveBoxes();
    const bytes = Uint8Array.from({ length: mine.length + 60 * stride }, (_, i) => (i * 131 + 7) & 0xff);
    bytes.set(mine, 25 * stride);
    let copies = 0;
    const slice = bytes.slice.bind(bytes);
    (bytes as { slice: typeof slice }).slice = (...a) => {
      copies++;
      return slice(...a);
    };
    const hit = lineUp(mine, [{ addr: "80001000", bytes }], stride, slots);
    if ("error" in hit) throw new Error(hit.error);
    expect(copies).toBe(0);
    expect(hit.targets).toEqual([(0x80001000 + 25 * stride).toString(16).toUpperCase()]);
    expect(hit.ram).toEqual(mine);
    expect(hit.ram.buffer).not.toBe(bytes.buffer);
  });
});

describe("live gba box editing", () => {
  const ewram = (...copies: [number, Uint8Array][]) => {
    const mem = Uint8Array.from({ length: 0x40000 }, (_, i) => (i * 197 + 11) & 0xff);
    for (const [o, b] of copies) mem.set(b, o);
    return mem;
  };
  const pointer = (to: number) => {
    const iw = new Uint8Array(0x8000);
    new DataView(iw.buffer).setUint32(0x5d8c, to, true);
    return iw;
  };

  it.each(["rs", "e", "frlg"])("finds %s boxes anywhere in ram and writes them back", async (kind) => {
    const s = await open(kind);
    if (!canLive(s)) throw new Error("not live");
    fill(s, 35);
    const { stride, slots } = s.liveLayout();
    expect([stride, slots]).toEqual([80, 420]);
    const game = s.liveBoxes();
    game.set(game.subarray(0, stride), 200 * stride);
    const at = 0x29ec4;
    const hit = locate(ewram([at, game]), 0x2000000, s.liveBoxes(), stride, slots);
    if ("error" in hit) throw new Error(hit.error);
    expect(hit.targets).toEqual([(0x2000000 + at).toString(16).toUpperCase()]);
    s.liveLoad(hit.ram);
    expect(s.boxes[6].slots[20]?.species).toBe(25);
    s.setLevel(s.boxes[1].slots[0]!, 60);
    s.boxes[1].slots[0]!.dirty = true;
    const sent = changedRanges(hit.ram, s.liveBoxes(), stride);
    expect(sent.map((r) => r.offset)).toEqual([30 * stride]);
    const again = await openSave(s.export(), "x.sav");
    expect(again.boxes[1].slots[0]?.level).toBe(60);
    expect(again.boxes[6].slots[20]?.species).toBe(25);
  });

  it("follows the pointer when emerald leaves a stale copy behind, and finds the boxes after they move", async () => {
    const s = await open("e");
    if (!canLive(s)) throw new Error("not live");
    fill(s, 10);
    const { stride, slots } = s.liveLayout();
    const box = s.liveBoxes();
    const mem = ewram([0x1000, box], [0x30000 - box.length, box]);
    const live = 0x2000000 + 0x30000 - box.length;
    const hit = locate(mem, 0x2000000, box, stride, slots, pointer(live - 4));
    expect("targets" in hit && hit.targets).toEqual([live.toString(16).toUpperCase()]);
    const both = locate(mem, 0x2000000, box, stride, slots);
    expect("targets" in both && both.targets.length).toBe(2);

    const moved = ewram([0x1000 + 0x44, box]);
    const after = locate(moved, 0x2000000, box, stride, slots);
    expect("targets" in after && after.targets).toEqual([(0x2001044).toString(16).toUpperCase()]);
  });

  it("needs something in the boxes to go on", async () => {
    const s = await open("e");
    if (!canLive(s)) throw new Error("not live");
    const { stride, slots } = s.liveLayout();
    expect(locate(ewram(), 0x2000000, s.liveBoxes(), stride, slots)).toHaveProperty("error");
  });
});
