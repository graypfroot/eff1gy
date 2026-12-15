import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { History } from "../src/lib/history";
import { decryptSave } from "../src/lib/scblock/block";
import { SIGNATURE_SIZE } from "../src/lib/n3ds/memecrypto";
import { CLOTHES } from "../src/lib/za/clothes";
import { BUILDERS } from "./all-fixtures";
import { buildSave, obj, sortBlocks, type FBlock } from "./fixtures-scblock";
import { blankGen6 } from "./fixtures-gen6";
import { blankGen7 } from "./fixtures-gen7";
import { svBlocks } from "./fixtures-sv";
import { zaBlocks } from "./fixtures-za";

const open = (d: Uint8Array) => openSave(d, "a.sav");

const SV_KEYS: [number, number][] = [[0x0221a618, 300], [0xcba20ed5, 300], [0x581667b1, 200], [0x5d6f8110, 200], [0x860cd8fb, 900], [0xd186222e, 250], [0xed0ac675, 150]];
const ZA_CAPS = [4800, 5300, 3000, 900, 300, 200, 700, 400, 200, 300];
const ZA_KEYS = CLOTHES.map(([key], i): [number, number] => [key, ZA_CAPS[i]]);
const CLOSETS = new Set([...SV_KEYS, ...ZA_KEYS].map(([k]) => k));
const KITAKAMI = 0x0623f549;

function rack(size: number, worn: [id: number, flags: number][] = []) {
  const d = new Uint8Array(size * 8);
  const v = new DataView(d.buffer);
  for (let i = 0; i < size; i++) {
    v.setUint32(i * 8, worn[i]?.[0] ?? 0xffff, true);
    v.setUint32(i * 8 + 4, worn[i]?.[1] ?? 0, true);
  }
  return d;
}

function read(d: Uint8Array): [id: number, flags: number][] {
  const v = new DataView(d.buffer, d.byteOffset, d.length);
  return Array.from({ length: d.length / 8 }, (_, i) => [v.getUint32(i * 8, true), v.getUint32(i * 8 + 4, true)]);
}

const blocksOf = (file: Uint8Array) => new Map(decryptSave(file).blocks.map((b) => [b.key, b]));
const withRacks = (blocks: FBlock[], racks: [number, number][], worn: [number, number][] = []) =>
  buildSave(sortBlocks([...blocks, ...racks.map(([k, n], i) => obj(k, rack(n, i ? [] : worn)))]));

const svSave = (worn: [number, number][] = []) => withRacks([...svBlocks(), obj(KITAKAMI, new Uint8Array(64))], SV_KEYS, worn);
const zaSave = (worn: [number, number][] = []) => withRacks(zaBlocks(1), ZA_KEYS, worn);

function changedBytes(a: Uint8Array, b: Uint8Array) {
  expect(b.length).toBe(a.length);
  const out: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i);
  return out;
}

const AREAS: Record<string, { at: number; len: number; bits: boolean }> = {
  xy: { at: 0x1a00, len: 0x1c0, bits: true },
  sm: { at: 0, len: 0x1a08, bits: false },
};

function blockAt(lengths: number[], i: number) {
  return lengths.slice(0, i).reduce((n, len) => n + ((len + 0x1ff) & ~0x1ff), 0);
}
AREAS.xy.at = blockAt([0x2c8, 0xb88, 0x2c, 0x38, 0x150, 0x4, 0x8], 7);
AREAS.sm.at = blockAt([0xde0, 0x7c, 0x14, 0xc0, 0x61c, 0xe00, 0xf78, 0x228, 0x104, 0x200, 0x20, 0x4, 0x58, 0x5e6, 0x36600, 0x572c, 0x8, 0x1080], 18);

async function checkUnlock(file: Uint8Array, save: SaveFile) {
  const before = save.export();
  const left = save.clothesLeft()!;
  save.allClothes = true;
  const out = save.export();
  const again = await open(out);
  expect(again.checksOk).toBe(true);
  expect(again.trainer).toEqual(save.trainer);
  expect([...again.all()].length).toBe([...save.all()].length);

  if (file.length === 0x65600 || file.length === 0x6be00) {
    const area = AREAS[file.length === 0x65600 ? "xy" : "sm"];
    const footer = file.length - 0x200;
    const diff = changedBytes(before, out);
    const inside = diff.filter((i) => i >= area.at && i < area.at + area.len);
    const sign = file.length === 0x6be00 ? [0x6ba00 + 0x100, 0x6ba00 + 0x100 + SIGNATURE_SIZE] : [0, 0];
    expect(diff.filter((i) => !inside.includes(i) && i < footer && !(i >= sign[0] && i < sign[1]))).toEqual([]);
    let bits = 0;
    for (const i of inside) {
      expect(before[i] & ~out[i]).toBe(0);
      for (let d = before[i] ^ out[i]; d; d >>= 1) bits += d & 1;
    }
    expect(bits).toBe(left);
  } else {
    const a = blocksOf(before);
    const b = blocksOf(out);
    expect([...b.keys()]).toEqual([...a.keys()]);
    let gained = 0;
    for (const [key, was] of a) {
      const now = b.get(key)!;
      expect([now.type, now.sub, now.data.length]).toEqual([was.type, was.sub, was.data.length]);
      if (!CLOSETS.has(key)) {
        if (Buffer.compare(was.data, now.data)) expect.fail(`block ${key.toString(16)} changed`);
        continue;
      }
      const old = read(was.data);
      const list = read(now.data);
      const held = list.map(([id]) => id).filter((id) => id !== 0xffff && id !== 0);
      expect(new Set(held).size).toBe(held.length);
      list.forEach(([id, flags], i) => {
        if (old[i][0] !== 0xffff) {
          expect(id).toBe(old[i][0]);
          expect(old[i][1] & ~flags).toBe(0);
        }
        if (id !== old[i][0] || flags !== old[i][1]) gained++;
      });
    }
    expect(gained).toBe(left);
  }
  expect(again.clothesLeft()).toBe(0);

  save.allClothes = false;
  expect(changedBytes(before, save.export())).toEqual([]);
  return left;
}

describe("clothes", () => {
  it("only games with a wardrobe offer it", async () => {
    const offered: string[] = [];
    for (const [kind, make] of Object.entries(BUILDERS)) {
      const s = await open(make());
      if (kind === "xy" || kind === "sm" || kind === "usum") s.trainer.gender = 0;
      if (s.hasClothes()) offered.push(kind);
    }
    expect(offered).toEqual(["xy", "sm", "sv", "za"]);
  });

  it.each([["boy", 0, 85], ["girl", 1, 187]])("x and y, %s", async (_who, gender, n) => {
    const file = blankGen6("XY");
    file.fill(0, AREAS.xy.at, AREAS.xy.at + AREAS.xy.len);
    const s = await open(file);
    s.trainer.gender = gender;
    const clean = await open(s.export());
    expect(await checkUnlock(file, clean)).toBe(n);
  });

  it("sun and moon, boys only", async () => {
    const file = blankGen7("SM");
    file.fill(0, AREAS.sm.at, AREAS.sm.at + AREAS.sm.len);
    const s = await open(file);
    s.trainer.gender = 1;
    expect((await open(s.export())).hasClothes()).toBe(false);
    s.trainer.gender = 0;
    expect(await checkUnlock(file, await open(s.export()))).toBe(310);
  });

  it("scarlet and violet keep what's already there", async () => {
    const file = svSave([[4002, 0], [4001, 0], [4192, 1]]);
    expect(await checkUnlock(file, await open(file))).toBe(1398 - 2);
  });

  it("legends z-a marks things only seen in a shop as owned", async () => {
    const file = zaSave([[1010101, 0x18], [1010202, 0]]);
    const s = await open(file);
    expect(await checkUnlock(file, s)).toBe(6757 - 1);
    s.allClothes = true;
    const tops = read(blocksOf(s.export()).get(0xd4bce690)!.data);
    expect(tops.slice(0, 2)).toEqual([[1010101, 0x18], [1010202, 0x10]]);
    expect(tops.filter(([id]) => id !== 0xffff).every(([, f]) => f & 0x10)).toBe(true);
  });

  it("leaves the holo pieces from the paid dlc out", () => {
    const styles = new Set(CLOTHES.flatMap(([, list]) => list).map((id) => Math.floor(id / 10000)));
    for (const holo of [125, 215, 831, 415, 506, 906]) expect(styles.has(holo)).toBe(false);
  });

  it("stops when a rack is full", async () => {
    const file = withRacks([...svBlocks(), obj(KITAKAMI, new Uint8Array(64))], SV_KEYS.map(([k]) => [k, 10]));
    const s = await open(file);
    expect(s.clothesLeft()).toBe(70);
    s.allClothes = true;
    expect((await open(s.export())).clothesLeft()).toBe(0);
  });

  it("asks for a newer game on old saves", async () => {
    const old = [await open(withRacks(svBlocks(), SV_KEYS)), await open(withRacks(zaBlocks(0), ZA_KEYS))];
    for (const s of old) {
      const before = s.export();
      expect(s.clothesLeft()).toBeNull();
      s.allClothes = true;
      expect(changedBytes(before, s.export())).toEqual([]);
    }
  });

  it("undoes and redoes", async () => {
    const file = zaSave();
    const s = await open(file);
    const before = s.export();
    const h = new History(s);
    s.allClothes = true;
    h.record(10_000);
    const dressed = s.export();
    h.undo();
    expect(changedBytes(before, s.export())).toEqual([]);
    expect(s.clothesLeft()).toBe(6757);
    h.redo();
    expect(changedBytes(dressed, s.export())).toEqual([]);
  });
});

const root = process.env.EFF1GY_SAVES ?? "";
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = root ? walk(root).filter((f) => statSync(f).size >= 0x60000 && statSync(f).size <= 8 << 20) : [];

describe.runIf(root)("clothes in real saves", () => {
  it.each(files.map((f) => [relative(root, f), f]))("%s", async (_name, path) => {
    const file = new Uint8Array(readFileSync(path));
    const s = await open(file).catch(() => null);
    if (!s || !s.checksOk) return;
    if (!s.hasClothes() || s.clothesLeft() === null) {
      const before = s.export();
      s.allClothes = true;
      expect(changedBytes(before, s.export())).toEqual([]);
      return;
    }
    const left = await checkUnlock(file, s);
    console.log(`${s.game} ${s.trainer.gender ? "girl" : "boy"} ${s.trainer.hours}h +${left}`);
  });
});
