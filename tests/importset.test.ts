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

  it("won't make a level 50 dragonite, and says so", async () => {
    for (const kind of ["e", "pt", "b2w2", "oras", "sv"]) {
      const [d] = await bring(kind, "Dragonite\nLevel: 50");
      expect(d.m.level, kind).toBeGreaterThanOrEqual(55);
      expect(d.warnings.join(), kind).toContain(`can't be lower than level ${d.m.level}`);
      expect(d.left, kind).toEqual([]);
    }
  });

  it("gives one-offs what the game gives them", async () => {
    const [moltres] = await bring("sv", "Moltres\nLevel: 70\nTimid Nature");
    expect([moltres.m.metLocation, moltres.m.metLevel, moltres.m.x.teraOrig, moltres.m.x.scale]).toEqual([24, 70, 9, 128]);
    expect(moltres.m.ivs.filter((v) => v === 31).length).toBeGreaterThanOrEqual(3);
    const [uxie] = await bring("pla", "Uxie\nLevel: 70");
    expect([uxie.m.metLocation, uxie.m.x.scale, uxie.m.x.height, uxie.m.x.weight]).toEqual([111, 127, 127, 127]);
    const [lair] = await bring("swsh", "Mewtwo\nLevel: 70");
    expect([lair.m.metLocation, lair.m.x.dynamax]).toEqual([244, 8]);
    const [rex] = await bring("za", "Chespin\nLevel: 50");
    expect(rex.m.ivs).toEqual([31, 31, 31, 15, 15, 15]);
    for (const x of [moltres, uxie, lair, rex]) expect(x.left).toEqual([]);
  });

  it("evolves things the way that game would", async () => {
    const [ghol] = await bring("sv", "Gholdengo\nLevel: 50");
    expect(ghol.m.x.evoCount).toBe(999);
    const [fancy] = await bring("sv", "Vivillon\nLevel: 50");
    expect(fancy.m.form).toBe(18);
    const [flower] = await bring("oras", "Flabébé\nLevel: 50");
    expect(flower.m.nickname).toBe("Flab\u00e9b\u00e9");
    const [wo] = await bring("sv", "Wo-Chien\nLevel: 60");
    expect(wo.m.ability).toBe(286);
  });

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
    expect(tusk.m.originGame).toBe(50);
    expect(tusk.m.metLevel).toBeGreaterThanOrEqual(45);
    expect([124, 126, 128]).toContain(valiant.m.metLocation);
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
