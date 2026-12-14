import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { applyShowdown, parseShowdown, toShowdown } from "../src/lib/showdown";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);
const load = (s: SaveFile, text: string) => {
  const r = applyShowdown(s, s.blank(), parseShowdown(text)[0]);
  if ("error" in r) throw new Error(r.error);
  return r;
};

const GARCHOMP = `Chompy (Garchomp) (F) @ Choice Scarf
Ability: Rough Skin
Level: 50
Shiny: Yes
Tera Type: Steel
EVs: 4 HP / 252 Atk / 252 Spe
Jolly Nature
IVs: 0 SpA
- Earthquake
- Outrage
- Stone Edge
- Fire Fang`;

describe("showdown sets", () => {
  it("reads a team with nicknames, genders, items and spreads", () => {
    const sets = parseShowdown(`${GARCHOMP}\n\nRotom-Wash @ Leftovers  \nAbility: Levitate\nEVs: 252 HP / 4 Def / 252 SpD\nCalm Nature\n- Hydro Pump\n- Volt Switch / Thunderbolt\n`);
    expect(sets).toHaveLength(2);
    expect(sets[0]).toMatchObject({ nickname: "Chompy", species: "Garchomp", gender: "F", item: "Choice Scarf", level: 50, shiny: true, tera: "Steel", nature: "Jolly" });
    expect(sets[0].evs).toEqual({ HP: 4, Atk: 252, Spe: 252 });
    expect(sets[0].ivs).toEqual({ SpA: 0 });
    expect(sets[1].moves).toEqual(["Hydro Pump", "Volt Switch"]);
  });

  it("builds and writes back the same set in scarlet/violet", async () => {
    const s = await open("sv");
    const { mon, warnings } = load(s, GARCHOMP);
    expect(warnings).toEqual([]);
    expect(mon.species).toBe(445);
    expect(mon.level).toBe(50);
    expect(s.isShiny(mon)).toBe(true);
    expect(s.gender(mon)).toBe("F");
    expect(toShowdown(s, mon)).toBe(`Chompy (Garchomp) (F) @ Choice Scarf
Ability: Rough Skin
Level: 50
Shiny: Yes
Happiness: ${mon.friendship}
Tera Type: Steel
EVs: 4 HP / 252 Atk / 252 Spe
Jolly Nature
IVs: 0 SpA
- Earthquake
- Outrage
- Stone Edge
- Fire Fang`.replace(mon.friendship === 255 ? "Happiness: 255\n" : "", ""));
  });

  it("picks forms and gigantamax in sword/shield", async () => {
    const s = await open("swsh");
    const rotom = load(s, "Rotom-Wash @ Leftovers\nAbility: Levitate\n- Hydro Pump").mon;
    expect([rotom.species, rotom.form]).toEqual([479, 2]);
    const zard = load(s, "Charizard-Gmax\nAbility: Solar Power\n- Fire Blast").mon;
    expect(zard.species).toBe(6);
    expect(zard.x.gmax).toBe(1);
  });

  it("keeps nature, gender, ability and shiny together on gen 3 pids", async () => {
    const s = await open("e");
    const { mon } = load(s, "Gardevoir (F)\nAbility: Trace\nShiny: Yes\nModest Nature\n- Psychic");
    expect(s.nature(mon)).toBe(15);
    expect(s.gender(mon)).toBe("F");
    expect(s.isShiny(mon)).toBe(true);
  });

  it("sets hidden power ivs and writes the type back", async () => {
    const s = await open("usum");
    const { mon } = load(s, "Magnezone\nAbility: Magnet Pull\nModest Nature\n- Hidden Power [Fire]\n- Thunderbolt");
    expect(toShowdown(s, mon)).toContain("- Hidden Power [Fire]");
    expect(mon.ivs.filter((v) => v === 30)).toHaveLength(3);
  });

  it("maps gen 2 dvs and stat exp", async () => {
    const s = await open("c");
    const { mon } = load(s, "Snorlax @ Leftovers\nIVs: 28 Atk\n- Body Slam");
    expect(mon.ivs[1]).toBe(14);
    expect(mon.evs[0]).toBe(65535);
    expect(toShowdown(s, mon)).toContain("IVs: 28 Atk");
  });

  it("says what it couldn't read", async () => {
    const s = await open("sv");
    expect(applyShowdown(s, s.blank(), parseShowdown("Missingno\n- Water Gun")[0])).toEqual({ error: "Didn't recognize “Missingno”" });
    const { warnings } = load(s, "Pikachu @ Unobtainium\n- Thunderbolt\n- Teleport Blast");
    expect(warnings).toEqual(["Didn't recognize “Unobtainium”", "Didn't recognize “Teleport Blast”"]);
  });
});
