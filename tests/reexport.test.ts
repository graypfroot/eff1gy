import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

// one save object written out more than once has to carry every change, not just the ones since it was opened
const kinds = Object.keys(BUILDERS);

function pal(s: SaveFile, name: string, species = 25) {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, 10);
  m.nickname = s.cleanText(name, s.nickLen);
  m.isNicknamed = true;
  m.dirty = true;
  s.fixup(m);
  return m;
}

const names = (s: SaveFile) => [...s.all()].map(([m]) => m.nickname);
const kinds2 = (s: SaveFile, species: number) => [...s.all()].filter(([m]) => m.species === species).length;

describe("saving the same save twice", () => {
  it.each(kinds)("%s: a pokemon removed after the first save stays gone", async (kind) => {
    const s = await openSave(BUILDERS[kind](), "a.sav");
    const m = pal(s, "Gone");
    s.set({ box: 1, index: 3 }, m);
    expect(names(await openSave(s.export(), "a.sav"))).toContain(m.nickname);
    s.set(s.find(m)!, null);
    expect(names(await openSave(s.export(), "a.sav"))).not.toContain(m.nickname);
  });

  it.each(kinds)("%s: a pokemon swapped after the first save shows up as the new one", async (kind) => {
    const s = await openSave(BUILDERS[kind](), "a.sav");
    const pikachu = kinds2(s, 25);
    const eevee = kinds2(s, 133);
    const a = pal(s, "First");
    s.set({ box: 1, index: 3 }, a);
    s.export();
    const at = s.find(a)!;
    s.set(at, null);
    s.set(at, pal(s, "Second", 133));
    const back = await openSave(s.export(), "a.sav");
    expect([kinds2(back, 25), kinds2(back, 133)]).toEqual([pikachu, eevee + 1]);
  });

  it.each(kinds)("%s: a box renamed and renamed back sticks", async (kind) => {
    const s = await openSave(BUILDERS[kind](), "a.sav");
    if (!s.boxes[0].name) return;
    const was = s.boxes[0].name;
    s.boxes[0].name = "TEMP";
    s.export();
    s.boxes[0].name = was;
    expect((await openSave(s.export(), "a.sav")).boxes[0].name).toBe(was);
  });

  it("a live editing snapshot doesn't leave a removed pokemon behind either", async () => {
    for (const kind of ["e", "sv"]) {
      const s = await openSave(BUILDERS[kind](), "a.sav");
      const live = s as unknown as { liveBoxes(): Uint8Array };
      const m = pal(s, "Live");
      s.set({ box: 1, index: 3 }, m);
      live.liveBoxes();
      s.set(s.find(m)!, null);
      expect(names(await openSave(s.export(), "a.sav"))).not.toContain(m.nickname);
    }
  });
});
