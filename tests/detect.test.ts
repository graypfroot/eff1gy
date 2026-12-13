import { describe, expect, it } from "vitest";
import { FORMATS, openSave } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

const EXPECTED: Record<string, string> = {
  r: "Red", g: "Gold", c: "Gold", rj: "Red", gj: "Gold", cj: "Gold", rs: "Ruby", e: "Ruby", frlg: "Ruby", dp: "Diamond", pt: "Diamond", hgss: "Diamond",
  bw: "Black", b2w2: "Black", xy: "X ·", oras: "X ·", sm: "Sun", usum: "Sun", lgpe: "Let's Go", bdsp: "Brilliant",
  swsh: "Sword", sv: "Scarlet", pla: "Legends: Arceus", za: "Legends: Z-A",
};

describe("format detection", () => {
  it.each(Object.keys(BUILDERS))("recognises %s as exactly one format", async (kind) => {
    const file = BUILDERS[kind]();
    const hits = FORMATS.filter((f) => f.test(file));
    expect(hits.map((f) => f.games)).toHaveLength(1);
    expect(hits[0].games.startsWith(EXPECTED[kind])).toBe(true);
    const save = await openSave(file, "x.sav");
    expect(save.checksOk).toBe(true);
    expect(save.export()).toEqual(file);
  });

  it("rejects files that are not saves", () => {
    for (const size of [0, 100, 0x8000, 0x20000, 0x80000, 0x100000]) {
      for (const fill of [0x00, 0xff]) {
        const junk = new Uint8Array(size).fill(fill);
        expect(FORMATS.filter((f) => f.test(junk)).map((f) => f.games), `${size} bytes of ${fill}`).toEqual([]);
      }
    }
  });
});
