import { describe, expect, it } from "vitest";
import { openSave, PARTY, type Mon, type SaveFile } from "../src/lib";
import { applyBatch } from "../src/lib/batch";
import { check, loadLearnsets } from "../src/lib/check";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);
const texts = (save: SaveFile, m: Mon, learn: Awaited<ReturnType<typeof loadLearnsets>>) => check(save, m, learn).map((i) => i.text);

function make(s: SaveFile, species: number, moves: number[], level = 50) {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  m.moves = [0, 0, 0, 0];
  moves.forEach((move, i) => s.setMove(m, i, move));
  s.fixup(m);
  return m;
}

describe("legality checks", () => {
  it.each(["r", "c", "e", "hgss", "b2w2", "oras", "usum", "lgpe", "bdsp", "swsh", "sv", "pla", "za"])("a new Pokémon in %s passes", async (kind) => {
    const s = await open(kind);
    const learn = await loadLearnsets(s);
    expect(texts(s, s.blank(), learn)).toEqual([]);
  });

  it("knows what each species can learn, by generation", async () => {
    const e = await open("e");
    const learn3 = (await loadLearnsets(e))!;
    expect(texts(e, make(e, 6, [53, 19, 89, 14]), learn3)).toEqual([]);
    expect(texts(e, make(e, 129, [150, 33, 175]), learn3)).toEqual([]);
    expect(texts(e, make(e, 129, [89]), learn3)).toEqual(["Magikarp cannot learn Earthquake"]);
    expect(texts(e, make(e, 25, [85, 57]), learn3)).toEqual([]);
    expect(texts(e, make(e, 235, [89, 94, 126, 58]), learn3)).toEqual([]);
    expect(texts(e, make(e, 3, [73]), learn3)).toEqual([]);

    const r = await open("r");
    const learn1 = (await loadLearnsets(r))!;
    expect(texts(r, make(r, 1, [53]), learn1)).toEqual(["Bulbasaur cannot learn Flamethrower"]);
    expect(texts(r, make(r, 151, [53, 94, 89, 63]), learn1)).toEqual([]);

    const usum = await open("usum");
    const learn7 = (await loadLearnsets(usum))!;
    expect(learn1.can(63, 86) && learn7.can(63, 86)).toBe(true);
    expect(learn3.can(149, 126)).toBe(true);
    expect(learn3.can(1, 53)).toBe(false);

    expect(await loadLearnsets(await open("pla"))).toBeNull();
    expect(await loadLearnsets(await open("lgpe"))).toBeNull();
  });

  it("flags impossible values", async () => {
    const s = await open("e");
    const learn = await loadLearnsets(s);
    const m = make(s, 6, [53, 53]);
    m.evs = [252, 252, 252, 0, 0, 0];
    m.exp += 999999;
    m.metLevel = 80;
    m.otName = "";
    expect(texts(s, m, learn).sort()).toEqual([
      "EV total 756 is over 510",
      "Experience does not match the level",
      "Knows the same move twice",
      "Met at a higher level than it is now",
      "Trainer name is empty",
    ]);
    const usum = await open("usum");
    const w = make(usum, 25, [85]);
    w.ability = 22;
    expect(texts(usum, w, await loadLearnsets(usum))).toContain("Ability does not belong to this species");
  });
});

describe("batch edit", () => {
  it.each(["c", "e", "hgss", "usum", "sv"])("changes every chosen Pokémon in %s", async (kind) => {
    const s = await open(kind);
    for (let i = 0; i < 5; i++) s.set({ box: 0, index: i }, make(s, 1 + i * 3, [33], 10 + i));
    s.set({ box: PARTY, index: 0 }, make(s, 25, [33], 5));
    const box = s.boxes[0].slots.filter((m): m is Mon => !!m);
    expect(applyBatch(s, box, { maxIvs: true, clearEvs: true, level: 100, shiny: true, maxPP: true, friendship: 255 })).toBe(5);
    for (const m of box) {
      expect(m.level).toBe(100);
      if (!s.has("gbStats")) expect(m.ivs.every((v) => v === s.maxIv)).toBe(true);
      expect(s.isShiny(m)).toBe(true);
      expect(m.ppUps[0]).toBe(3);
      expect(m.friendship).toBe(255);
    }
    expect(s.party[0].level).toBe(5);
    expect(applyBatch(s, box, { level: 100 })).toBe(0);
    const again = await openSave(s.export(), "x.sav");
    expect(again.checksOk).toBe(true);
    for (const m of again.boxes[0].slots.slice(0, 5)) {
      expect(m!.level).toBe(100);
      expect(again.isShiny(m!)).toBe(true);
    }
  });

  it("claiming a Pokémon keeps it from changing colour", async () => {
    const s = await open("e");
    const m = make(s, 6, [53]);
    m.tid = 1;
    m.sid = 2;
    s.setShiny(m, true);
    expect(applyBatch(s, [m], { claim: true })).toBe(1);
    expect([m.tid, m.sid, m.otName]).toEqual([s.trainer.tid, s.trainer.sid, s.trainer.name]);
    expect(s.isShiny(m)).toBe(true);
  });
});
