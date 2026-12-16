import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";
import { buildSet } from "../src/lib/importset";
import { parseShowdown } from "../src/lib/showdown";
import { BUILDERS } from "./all-fixtures";

async function bring(kind: string, text: string) {
  const s = await openSave(BUILDERS[kind](), kind);
  const learn = await loadLearnsets(s);
  return parseShowdown(text).map((set) => {
    const r = buildSet(s, () => s.blank(), set, learn);
    if ("error" in r) throw new Error(r.error);
    const m = r.mon;
    return { s, m, warnings: r.warnings, left: check(s, m, learn).map((i) => i.text), moves: m.moves.filter(Boolean).map((v) => s.data.moves[v]?.n) };
  });
}

describe("showdown sets that get made legal", () => {
  it.each(["r", "c", "e", "frlg", "dp", "hgss", "bw", "b2w2", "xy", "oras", "sm", "usum", "lgpe", "swsh", "bdsp", "pla", "sv", "za"])("leaves nothing to complain about in %s", async (kind) => {
    const s = await openSave(BUILDERS[kind](), kind);
    const learn = await loadLearnsets(s);
    for (const name of ["Pikachu", "Gyarados", "Machamp", "Eevee", "Magikarp", "Gengar", "Garchomp", "Lucario", "Scizor", "Sylveon"]) {
      const sp = s.data.species.findIndex((x) => x?.n === name);
      const probe = s.blank();
      if (sp > 0) s.setSpecies(probe, sp);
      if (sp < 1 || probe.species !== sp || !s.info(probe)) continue;
      for (const extra of ["", "\nLevel: 50", "\nLevel: 50\nShiny: Yes"]) {
        const r = buildSet(s, () => s.blank(), parseShowdown(name + extra)[0], learn);
        expect("error" in r ? r.error : check(s, r.mon, learn).map((i) => `${name}${extra}: ${i.text}`)).toEqual([]);
      }
    }
  }, 60000);

  it("keeps egg moves and perfect ivs in the older games by hatching it", async () => {
    const [skarm] = await bring("e", "Skarmory @ Leftovers\nAbility: Keen Eye\nImpish Nature\n- Spikes\n- Whirlwind\n- Drill Peck\n- Rest");
    expect(skarm.left).toEqual([]);
    expect(skarm.moves).toEqual(["Spikes", "Whirlwind", "Drill Peck", "Rest"]);
    expect(skarm.m.ivs).toEqual([31, 31, 31, 31, 31, 31]);
    expect([skarm.m.metLevel, skarm.m.originGame]).toEqual([0, 3]);
    const [chomp] = await bring("pt", "Garchomp\nAbility: Sand Veil\nShiny: Yes\nJolly Nature\n- Outrage\n- Earthquake");
    expect([chomp.m.originGame, chomp.m.eggLocation, chomp.s.isShiny(chomp.m), chomp.s.nature(chomp.m)]).toEqual([12, 2000, true, 13]);
    expect(chomp.m.ivs).toEqual([31, 31, 31, 31, 31, 31]);
  });

  it("says a pokemon is from the game you're in when it lives there", async () => {
    expect((await bring("pt", "Heatran\nTimid Nature"))[0].m.originGame).toBe(12);
    const [bug] = await bring("b2w2", "Volcarona\nTimid Nature");
    expect([bug.m.originGame, bug.m.metLevel]).toEqual([23, 35]);
  });

  it("picks places and levels that make sense in scarlet and violet", async () => {
    const [tusk, valiant, mienfoo] = await bring("sv", "Great Tusk\n\nIron Valiant\n\nMienfoo\nLevel: 5");
    expect([tusk.m.originGame, tusk.m.metLocation, tusk.m.metLevel]).toEqual([50, 124, 52]);
    expect([valiant.m.originGame, valiant.m.metLocation]).toEqual([51, 128]);
    expect([mienfoo.m.eggLocation, mienfoo.m.metLevel]).toEqual([30023, 1]);
    expect([tusk.left, valiant.left, mienfoo.left]).toEqual([[], [], []]);
  });

  it("gets mythicals from an event and says so when it can't", async () => {
    const [mew] = await bring("pt", "Mew\nLevel: 100\n- Psychic\n- Surf");
    expect([mew.left, mew.m.fateful, mew.moves]).toEqual([[], true, ["Psychic", "Surf"]]);
    const [rock] = await bring("sv", "Regirock\n- Rock Slide");
    expect(rock.warnings.join()).toContain("Regirock couldn't be made legal");
  });

  it("tells you which move it had to drop", async () => {
    const [pika] = await bring("sv", "Pikachu\n- Thunderbolt\n- Spore");
    expect(pika.moves).toEqual(["Thunderbolt"]);
    expect(pika.warnings).toEqual(["Pikachu cannot learn Spore"]);
  });
});
