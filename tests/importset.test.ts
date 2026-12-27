import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";
import { buildSet } from "../src/lib/importset";
import { parseShowdown } from "../src/lib/showdown";
import { cardsFor } from "../src/lib/cards";
import { eventGirl, ruinsFits } from "../src/lib/rng";
import { seedIssue } from "../src/lib/seeds";
import { legalize } from "../src/lib/legalize";
import { placeEncounter } from "../src/lib/encounters";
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

  it("gets raid bosses from a raid, seed and all", async () => {
    const [mew2] = await bring("sv", "Mewtwo");
    expect([mew2.m.metLocation, mew2.m.metLevel, mew2.m.x.teraOrig, mew2.m.fateful]).toEqual([30024, 100, 13, false]);
    expect(mew2.m.ivs).toEqual([31, 31, 31, 31, 31, 31]);
    expect(mew2.m.ribbons).toContain("Mightiest Mark");
    expect(mew2.left).toEqual([]);
    mew2.m.pid = (mew2.m.pid ^ 0x40000) >>> 0;
    expect(seedIssue(mew2.s, mew2.m)).toBe(true);
    expect(legalize(mew2.s, mew2.m, null)).toBeTruthy();
    expect(seedIssue(mew2.s, mew2.m)).toBe(false);
  });

  it("gives events the day, size and numbers they really had", async () => {
    const [mew] = await bring("sv", "Mew");
    expect([mew.m.metDate, mew.m.x.height, mew.m.x.weight, mew.m.x.scale]).toEqual([[2023, 8, 10], 0, 0, 128]);
    const [celebi, aura] = await bring("frlg", "Celebi\n\nMew");
    for (const { m, left } of [celebi, aura]) {
      expect(left).toEqual([]);
      expect(eventGirl(m)).toBe(m.otGender);
    }
    const [zacian] = await bring("swsh", "Zacian\nShiny: Yes\nLevel: 100");
    expect(zacian.m.pid & 0xffff).toBe(0x2802);
    expect((zacian.m.pid >>> 16) ^ (zacian.m.pid & 0xffff) ^ zacian.m.tid ^ zacian.m.sid).toBe(0);
    zacian.m.pid = (zacian.m.pid ^ 0x10001) >>> 0;
    expect(check(zacian.s, zacian.m, null).map((i) => i.text).join()).toMatch(/event: PID/);
    legalize(zacian.s, zacian.m, null);
    expect(zacian.m.pid & 0xffff).toBe(0x2802);
  });

  it("has shiny events from gen 5 and paldea's own species right", async () => {
    const [gene] = await bring("bw", "Genesect\nShiny: Yes\nLevel: 100");
    expect(gene.s.isShiny(gene.m)).toBe(true);
    expect(gene.m.pid & 0xff00).toBe(0);
    expect(gene.left).toEqual([]);
    gene.m.pid = (gene.m.pid ^ 0x1000_1000) >>> 0;
    expect(check(gene.s, gene.m, null).map((i) => i.text).join()).toMatch(/event: PID/);
    legalize(gene.s, gene.m, null);
    expect(gene.m.pid & 0xff00).toBe(0);
    const names = cardsFor("9", 935).map((c) => c.title);
    expect(names.join()).toContain("Charcadet");
    const [box] = await bring("swsh", "Zacian\nShiny: Yes\nLevel: 100");
    expect(box.warnings).toEqual([]);
    const [dull] = await bring("sv", "Koraidon\nShiny: Yes\nLevel: 72");
    expect(dull.s.isShiny(dull.m) || dull.warnings.join().includes("never shiny")).toBe(true);
  });

  it("knows what picks an unown's letter, a maushold's family and a mewtwo's level", async () => {
    const [unown] = await bring("pt", "Unown");
    expect(ruinsFits(unown.m.form, unown.m.pid, unown.m.ivs)).toBe(true);
    const others = [0, 1, 2, 6, 7, 9, 10, 11, 12, 14].filter((f) => f !== unown.m.form);
    expect(others.some((f) => ruinsFits(f, unown.m.pid, unown.m.ivs))).toBe(false);
    unown.m.form = others[0];
    expect(unown.left.length).toBe(0);
    expect(check(unown.s, unown.m, null).some((i) => i.severe && /pattern/.test(i.text))).toBe(true);

    const [three] = await bring("sv", "Maushold");
    expect(three.m.ec % 100 === 0).toBe(three.m.form === 0);
    three.m.form ^= 1;
    expect(check(three.s, three.m, null).map((i) => i.text).join()).toMatch(/decides its form/);
    legalize(three.s, three.m, null);
    expect(three.m.ec % 100 === 0).toBe(three.m.form === 0);

    const [old] = await bring("r", "Mewtwo\nLevel: 50");
    expect(old.m.level).toBe(70);
  });

  it("tells you which move it had to drop", async () => {
    const [pika] = await bring("sv", "Pikachu\n- Thunderbolt\n- Spore");
    expect(pika.moves).toEqual(["Thunderbolt"]);
    expect(pika.warnings).toEqual(["Pikachu cannot learn Spore"]);
  });

  it("knows bulbasaur in z-a is a gift with three perfect ivs, and says so when the ivs change", async () => {
    const [b] = await bring("za", "Bulbasaur\nLevel: 5\nIVs: 23 HP / 0 Atk / 1 Def / 8 SpA / 26 SpD / 17 Spe");
    expect(b.m.ivs.filter((v) => v === 31).length).toBeGreaterThanOrEqual(3);
    expect(b.m.ivs.slice(1, 3)).toEqual([0, 1]);
    expect(b.warnings).toEqual(["Bulbasaur's IVs had to change to be legal"]);
    expect(b.left).toEqual([]);
    const [p] = await bring("za", "Pidgey\nLevel: 5\nIVs: 23 HP / 0 Atk / 1 Def / 8 SpA / 26 SpD / 17 Spe");
    expect(p.m.ivs).toEqual([23, 0, 1, 17, 8, 26]);
    expect(p.warnings).toEqual([]);
  });

  it("won't pass a z-a gift that isn't what the game gives out", async () => {
    const s = await openSave(BUILDERS.za(), "za");
    const learn = await loadLearnsets(s);
    const fresh = s.blank();
    expect([fresh.species, fresh.metLocation, check(s, fresh, learn)]).toEqual([16, 6, []]);
    const wild = s.blank();
    s.setSpecies(wild, 1);
    Object.assign(wild, { metLocation: 6, metLevel: 5, ivs: [23, 0, 1, 17, 8, 26] });
    expect(check(s, wild, learn).map((i) => i.text)).toContain("Bulbasaur can't be found at Vert District in Legends: Z-A");
    const gift = s.blank();
    s.setSpecies(gift, 1);
    placeEncounter(s, gift, true);
    expect([gift.metLocation, gift.ivs.filter((v) => v === 31).length >= 3, check(s, gift, learn)]).toEqual([30027, true, []]);
    gift.ivs = [23, 0, 1, 17, 8, 26];
    expect(check(s, gift, learn).map((i) => i.text)).toContain("PID and IVs don't fit the pattern the game creates Pokémon with");
    legalize(s, gift, learn);
    expect([gift.ivs.filter((v) => v === 31).length >= 3, check(s, gift, learn)]).toEqual([true, []]);
  });
});
