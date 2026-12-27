import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { recover } from "../src/lib/recover";
import { BUILDERS } from "./all-fixtures";

const SECTOR = 0x1000;
const MAIN = 14 * SECTOR;
const OLDER = "Some of it is from an older save, so recent progress may be missing";
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const fingerprint = (s: SaveFile) => [...s.all()].map(([m, l]) => `${l.box}:${l.index}:${m.species}:${m.level}:${m.pid}`).sort().join("|");

async function withMons(kind: string, extra = 6) {
  const s = await openSave(BUILDERS[kind](), "x.sav");
  for (let i = 0; i < extra; i++) {
    const m = s.blank();
    s.setSpecies(m, 1 + i * 3);
    s.setLevel(m, 10 + i);
    s.set({ box: 0, index: i }, m);
  }
  const bytes = s.export();
  return { bytes, clean: await openSave(bytes, "x.sav") };
}

describe("holding an eff1gy", () => {
  it("leaves a healthy save alone", async () => {
    const { bytes, clean } = await withMons("e");
    const r = await recover(bytes, "x.sav");
    expect(r.notes).toEqual([{ kind: "info", text: "Nothing was wrong with this save" }]);
    expect(fingerprint(r.save!)).toBe(fingerprint(clean));
  });

  it("fixes gen 3 section checksums without losing anything", async () => {
    const { bytes, clean } = await withMons("e");
    const broken = bytes.slice();
    for (let i = 0; i < 14; i++) broken[i * SECTOR + 0xff6] ^= 0xff;
    broken[MAIN + 0xff6] ^= 0xff;
    const r = await recover(broken, "x.sav");
    expect(r.save!.checks.every((c) => c.ok)).toBe(true);
    expect(fingerprint(r.save!)).toBe(fingerprint(clean));
    expect(r.notes.some((n) => /checksums/.test(n.text))).toBe(true);
  });

  it("rebuilds gen 3 from the other slot when a section is wrecked", async () => {
    const { bytes } = await withMons("e");
    const twice = await openSave(bytes, "x.sav");
    const m = twice.blank();
    twice.setSpecies(m, 150);
    twice.set({ box: 0, index: 10 }, m);
    const newer = twice.export();
    const sec = [...Array(14).keys()].find((i) => newer[MAIN * 0 + i * SECTOR + 0xff4] === 5 || newer[MAIN + i * SECTOR + 0xff4] === 5)!;
    const active = (await openSave(newer, "x.sav")) as unknown as { slot: number };
    const broken = newer.slice();
    for (let i = 0; i < 14; i++) {
      const ofs = active.slot * MAIN + i * SECTOR;
      if ((broken[ofs + 0xff4] | (broken[ofs + 0xff5] << 8)) === 5) broken.fill(0x5a, ofs, ofs + 0xf80);
    }
    expect(sec).toBeGreaterThanOrEqual(0);
    const r = await recover(broken, "x.sav");
    expect(r.save!.checks.every((c) => c.ok)).toBe(true);
    expect(r.notes.some((n) => /best copy/.test(n.text))).toBe(true);
    expect([...r.save!.all()].filter(([x]) => x.bad)).toEqual([]);
  });

  it("brings back a gen 5 save whose checksum table broke", async () => {
    const { bytes, clean } = await withMons("bw");
    const broken = bytes.slice();
    const table = 0x23f00;
    broken[table + 0x10] ^= 0xff;
    await expect(openSave(broken, "x.sav")).rejects.toThrow(/Unrecognized/);
    const r = await recover(broken, "x.sav");
    expect(r.save).not.toBeNull();
    expect(fingerprint(r.save!)).toBe(fingerprint(clean));
    expect(r.notes.some((n) => /checksum table/.test(n.text))).toBe(true);
  });

  it("restores gen 2 from its backup copy", async () => {
    const { bytes, clean } = await withMons("c");
    const s = (await openSave(bytes, "x.sav")) as unknown as { O: { party: number } };
    const broken = bytes.slice();
    broken.fill(0x77, s.O.party, s.O.party + 0x100);
    const r = await recover(broken, "x.sav");
    expect(r.notes.some((n) => /backup copy/.test(n.text))).toBe(true);
    expect(fingerprint(r.save!)).toBe(fingerprint(clean));
  });

  it("handles junk at the end and files that got cut short", async () => {
    const { bytes, clean } = await withMons("e");
    const long = new Uint8Array(bytes.length + 700).fill(0x33);
    long.set(bytes);
    const r1 = await recover(long, "x.sav");
    expect(fingerprint(r1.save!)).toBe(fingerprint(clean));
    const short = bytes.slice(0, bytes.length - 300);
    const r2 = await recover(short, "x.sav");
    expect(r2.save).not.toBeNull();
    expect(r2.bytes!.length).toBe(bytes.length);
  });

  it("salvages a pokemon whose own checksum broke", async () => {
    const { bytes } = await withMons("usum");
    const s = await openSave(bytes, "main");
    const m = s.get({ box: 0, index: 2 })!;
    const raw = m.raw!.slice();
    raw[6] ^= 0xff;
    const broken = s.importMon(raw);
    expect(broken === null || broken.bad).toBe(true);
    const idx = bytes.findIndex((_, i) => i + 8 <= bytes.length && bytes[i] === m.raw![0] && bytes[i + 1] === m.raw![1] && bytes[i + 2] === m.raw![2] && bytes[i + 3] === m.raw![3] && bytes[i + 6] === m.raw![6] && bytes[i + 7] === m.raw![7]);
    const file = bytes.slice();
    file[idx + 6] ^= 0xff;
    const before = await openSave(file, "main");
    expect([...before.all()].filter(([x]) => x.bad).length).toBe(1);
    const r = await recover(file, "main");
    expect(r.notes.some((n) => /Recovered 1/.test(n.text))).toBe(true);
    expect(r.save!.get({ box: 0, index: 2 })!.species).toBe(m.species);
  });

  it("doesn't turn a blank or erased file into a save", async () => {
    for (const fill of [0, 0xff]) expect((await recover(new Uint8Array(0x80000).fill(fill), "x.sav")).save).toBeNull();
  });

  it("prefers the newer gen 3 slot when only part of it broke", async () => {
    const { bytes, clean } = await withMons("e");
    const slot = (clean as unknown as { slot: number }).slot;
    const broken = bytes.slice();
    broken[slot * MAIN + 13 * SECTOR + 0xff4] = 0x77;
    const r = await recover(broken, "x.sav");
    expect(fingerprint(r.save!)).toBe(fingerprint(clean));
    expect(r.notes.some((n) => /Nothing was wrong/.test(n.text))).toBe(false);
  });

  it("takes the gen 4 backup over a broken block and says progress may be missing", async () => {
    const { bytes } = await withMons("pt");
    const marked = (await openSave(bytes, "x.sav"));
    const m = marked.blank();
    marked.setSpecies(m, 25);
    marked.set({ box: 3, index: 10 }, m);
    const diff = marked.export().findIndex((b, i) => b !== bytes[i]);
    const broken = bytes.slice();
    broken[diff] ^= 0x40;
    const r = await recover(broken, "x.sav");
    expect(fingerprint(r.save!)).toBe(fingerprint(await openSave(BUILDERS.pt(), "x.sav")));
    expect(r.save!.checks.every((c) => c.ok)).toBe(true);
    expect(r.notes).toContainEqual({ kind: "lost", text: OLDER });
  });

  it("really reseals gen 2 when both copies of a byte broke", async () => {
    const { bytes } = await withMons("c");
    const s = (await openSave(bytes, "x.sav")) as unknown as { O: { backup: [number, number, number][] } };
    const [from, , dest] = s.O.backup[0];
    const broken = bytes.slice();
    broken[from + 4] ^= 1;
    broken[dest + 4] ^= 1;
    expect((await openSave(broken, "x.sav")).checks.every((c) => c.ok)).toBe(false);
    const r = await recover(broken, "x.sav");
    expect(r.save!.checks.every((c) => c.ok)).toBe(true);
    expect(r.notes.some((n) => /Nothing was wrong/.test(n.text))).toBe(false);
  });

  it("keeps a 64 KB gen 3 file the same size", async () => {
    const { bytes } = await withMons("e");
    const one = bytes.slice(0, 0x10000);
    one[0x100] ^= 1;
    const r = await recover(one, "x.sav");
    expect(r.bytes!.length).toBe(0x10000);
  });

  it("won't 'recover' random junk as pokemon", async () => {
    const { bytes } = await withMons("usum");
    const s = await openSave(bytes, "main");
    const filler = s.blank();
    s.setSpecies(filler, 1);
    const marked = (await openSave(bytes, "main"));
    for (let b = 1; b < 8; b++) for (let i = 0; i < 30; i++) marked.set({ box: b, index: i }, filler);
    const out = marked.export();
    let seed = 7;
    const junk = bytes.slice();
    for (let i = 0; i < out.length; i++) if (out[i] !== bytes[i]) junk[i] = (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24;
    const r = await recover(junk, "main");
    expect(r.notes.some((n) => /Recovered \d+ Pokémon/.test(n.text))).toBe(false);
  });

  for (const kind of ["g", "c"]) {
    it(`keeps the good gen 2 backup when the main copy broke (${kind})`, async () => {
      const s = await openSave(BUILDERS[kind](), "x.sav");
      s.trainer.money = 4321;
      const bytes = s.export();
      const { O } = s as unknown as { O: { money: number; backup: [number, number, number][] } };
      const [from, , dest] = O.backup.find(([f, t]) => O.money >= f && O.money < t)!;
      const broken = bytes.slice();
      broken[O.money] ^= 0x80;
      const r = await recover(broken, "x.sav");
      expect(r.save!.trainer.money).toBe(4321);
      expect(r.bytes!.subarray(dest + O.money - from, dest + O.money - from + 3)).toEqual(bytes.subarray(O.money, O.money + 3));
      expect(r.notes.some((n) => /backup copy/.test(n.text))).toBe(true);
    });
  }

  for (const kind of ["dp", "pt", "hgss"]) {
    it(`doesn't trust a gen 4 block over its good backup (${kind})`, async () => {
      const a = await openSave(BUILDERS[kind](), "x.sav");
      a.trainer.money = 1000;
      const b = await openSave(a.export(), "x.sav");
      b.trainer.money = 3000;
      const bytes = b.export();
      const { generalAt, L } = b as unknown as { generalAt: number; L: { trainer: number } };
      const broken = bytes.slice();
      broken[generalAt + L.trainer + 0x17] ^= 0x40;
      const r = await recover(broken, "x.sav");
      expect(r.save!.trainer.money).toBe(1000);
      expect(r.notes).toContainEqual({ kind: "lost", text: OLDER });
    });
  }

  it("keeps newer gen 3 progress when one section of it broke, and says so", async () => {
    const s = await openSave(BUILDERS.e(), "x.sav");
    s.trainer.money = 91234;
    const bytes = s.export();
    const slot = (s as unknown as { slot: number }).slot;
    const broken = bytes.slice();
    const sec = [...Array(14).keys()].map((i) => slot * MAIN + i * SECTOR).find((o) => u16(broken, o + 0xff4) === 9)!;
    broken[sec + 0xff4] = 0x77;
    expect((await openSave(broken, "x.sav")).trainer.money).toBe(3000);
    const r = await recover(broken, "x.sav");
    expect(r.save!.trainer.money).toBe(91234);
    expect(r.notes).toContainEqual({ kind: "lost", text: OLDER });
    expect(r.notes.some((n) => /Nothing was wrong/.test(n.text))).toBe(false);
  });

  it("fixes a gen 3 signature and save index instead of calling it healthy", async () => {
    const { bytes } = await withMons("e");
    const slot = (await openSave(bytes, "x.sav") as unknown as { slot: number }).slot;
    const broken = bytes.slice();
    broken[slot * MAIN + 3 * SECTOR + 0xff8] ^= 1;
    broken[slot * MAIN + 7 * SECTOR + 0xffc] ^= 4;
    const r = await recover(broken, "x.sav");
    expect(r.notes.some((n) => /Nothing was wrong/.test(n.text))).toBe(false);
    expect(r.save!.checks.every((c) => c.ok)).toBe(true);
    for (let s = 0; s < 2; s++) {
      const counts = new Set([...Array(14).keys()].map((i) => u32(r.bytes!, s * MAIN + i * SECTOR + 0xffc)));
      expect(counts.size).toBe(1);
      for (let i = 0; i < 14; i++) expect(u32(r.bytes!, s * MAIN + i * SECTOR + 0xff8)).toBe(0x08012025);
    }
  });

  for (const kind of ["r", "g", "c"]) {
    it(`says a game boy box list is broken (${kind})`, async () => {
      const s = await openSave(BUILDERS[kind](), "x.sav");
      for (let i = 0; i < 3; i++) s.set({ box: 1, index: i }, s.blank());
      const bytes = s.export();
      const at = 0x4000 + (kind === "r" ? 1122 : 1104);
      const broken = bytes.slice();
      broken[at + 4] = 0;
      const r = await recover(broken, "x.sav");
      expect(r.notes.some((n) => n.kind === "lost")).toBe(true);
      expect(r.save!.boxes[1].slots.filter(Boolean)).toHaveLength(3);
    });
  }

  it("says so when there's no save in the file", async () => {
    const r = await recover(new Uint8Array(5000).map((_, i) => (i * 37) & 0xff), "junk.bin");
    expect(r.save).toBeNull();
    expect(r.notes[0].kind).toBe("lost");
  });
});
