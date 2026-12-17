import { describe, expect, it } from "vitest";
import { openSave, PARTY, type Mon, type SaveFile } from "../src/lib";
import { applyBatch } from "../src/lib/batch";
import { check, loadLearnsets, rngIssue } from "../src/lib/check";
import { leftovers } from "../src/lib/leftovers";
import { fixRng, legalize } from "../src/lib/legalize";
import { applyShowdown, parseShowdown, toShowdown } from "../src/lib/showdown";
import { encounterIssue, placeEncounter } from "../src/lib/encounters";
import { adopt } from "../src/lib/transfer";
import { cardsFor, type Card } from "../src/lib/cards";
import { eventCard } from "../src/lib/events";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);
const texts = (save: SaveFile, m: Mon, learn: Awaited<ReturnType<typeof loadLearnsets>>) => check(save, m, learn).map((i) => i.text);

function make(s: SaveFile, species: number, moves: number[], level = 50) {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, level);
  m.moves = [0, 0, 0, 0];
  moves.forEach((move, i) => s.setMove(m, i, move));
  placeEncounter(s, m);
  s.fixup(m);
  return m;
}

describe("legality checks", () => {
  it.each(["r", "c", "e", "hgss", "b2w2", "oras", "usum", "lgpe", "bdsp", "swsh", "sv", "pla", "za"])("a new Pokémon in %s passes", async (kind) => {
    const s = await open(kind);
    const learn = await loadLearnsets(s);
    const m = s.blank();
    expect(texts(s, m, learn)).toEqual([]);
    legalize(s, m, learn);
    expect(texts(s, m, learn)).toEqual([]);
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

    expect((await loadLearnsets(await open("pla")))?.only).toEqual([47]);
    expect((await loadLearnsets(await open("lgpe")))?.only).toEqual([42, 43]);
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
      "Met at level 80, but Pallet Town only has it at level 5",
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
    if (s.has("otGender")) {
      for (const m of box) Object.assign(m, { otName: s.trainer.name, tid: s.trainer.tid, sid: s.trainer.sid, otGender: s.trainer.gender ^ 1, dirty: false });
      expect(applyBatch(s, box, { claim: true })).toBe(5);
      expect(box.every((m) => m.otGender === s.trainer.gender && m.dirty)).toBe(true);
    }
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

describe("pid, origin and training rules", () => {
  it("checks gender and ability against the PID on DS games", async () => {
    const s = await open("hgss");
    const m = make(s, 403, [33]);
    m.pid = 0x00010011;
    m.genderId = 0;
    const ai = s.info(m)!.ai!;
    m.ability = ai[0];
    expect(texts(s, m, null)).toEqual(expect.arrayContaining(["Gender doesn't match its PID", "Ability doesn't match its PID"]));
    m.genderId = 1;
    m.ability = ai[1];
    expect(texts(s, m, null)).not.toEqual(expect.arrayContaining(["Gender doesn't match its PID"]));
    expect(texts(s, m, null)).not.toEqual(expect.arrayContaining(["Ability doesn't match its PID"]));
  });

  it("warns about the wrong Wurmple evolution without calling it illegal", async () => {
    const s = await open("e");
    const m = make(s, 266, [33]);
    m.pid = 9 << 16;
    const hit = check(s, m, null).find((i) => i.text.includes("Wurmple"));
    expect(hit?.severe).toBe(false);
    m.pid = 3 << 16;
    expect(check(s, m, null).some((i) => i.text.includes("Wurmple"))).toBe(false);
  });

  it("flags origins, dates and names that can't happen", async () => {
    const e = await open("e");
    const m = make(e, 25, [84]);
    m.originGame = 7;
    m.nickname = "ABCDEFGHIJKLM";
    expect(texts(e, m, null)).toEqual(expect.arrayContaining(["Came from a game that can't send Pokémon here", "Nickname is too long"]));
    m.originGame = 0;
    expect(check(e, m, null).find((i) => i.text === "Origin game is blank")?.severe).toBe(false);

    const h = await open("hgss");
    const n = make(h, 25, [84]);
    n.metDate = [2020, 2, 30];
    expect(texts(h, n, null)).toContain("Met date isn't a real date");
  });

  it("knows when a move is only learned by leveling up", async () => {
    const s = await open("hgss");
    const learn = await loadLearnsets(s);
    const m = make(s, 459, [452], 20);
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    expect(texts(s, m, learn)).toContain("Snover only learns Wood Hammer at level 36");
    s.setLevel(m, 40);
    expect(texts(s, m, learn).filter((t) => t.includes("Wood Hammer"))).toEqual([]);
    s.setLevel(m, 20);
    m.eggLocation = 2000;
    expect(texts(s, m, learn).filter((t) => t.includes("Wood Hammer"))).toEqual([]);
  });

  it("knows Hyper Training needs level 100, or 50 in Scarlet and Violet", async () => {
    const sw = await open("swsh");
    const m = make(sw, 25, [84], 60);
    m.x.hyperAtk = 1;
    m.ivs[1] = 31;
    expect(texts(sw, m, null)).toEqual(expect.arrayContaining(["Hyper Trained below level 100", "Hyper Trained an IV that was already 31"]));

    const sv = await open("sv");
    const n = make(sv, 25, [84], 60);
    n.x.hyperAtk = 1;
    n.ivs[1] = 10;
    expect(texts(sv, n, null).filter((t) => t.startsWith("Hyper"))).toEqual([]);
    sv.setLevel(n, 40);
    expect(texts(sv, n, null)).toContain("Hyper Trained below level 50");
  });
});

describe("make legal", () => {
  const severe = (s: SaveFile, m: Mon, learn: Awaited<ReturnType<typeof loadLearnsets>>) => check(s, m, learn).filter((i) => i.severe).map((i) => i.text);

  it("leaves legal Pokémon alone", async () => {
    const s = await open("hgss");
    const learn = await loadLearnsets(s);
    expect(legalize(s, make(s, 25, [84], 30), learn)).toBe(false);
  });

  it("fixes a pile of problems at once and keeps them fixed after saving", async () => {
    const s = await open("hgss");
    const learn = await loadLearnsets(s);
    const m = make(s, 403, [33], 20);
    m.moves = [33, 33, 452, 0];
    m.pid = 0x00010011;
    m.genderId = 0;
    m.ability = s.info(m)!.ai![0];
    m.evs = [255, 255, 255, 0, 0, 0];
    m.exp += 999999;
    m.metLevel = 80;
    m.otName = "";
    m.metDate = [2020, 2, 30];
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    expect(severe(s, m, learn).length).toBeGreaterThan(5);
    expect(legalize(s, m, learn)).toBe(true);
    expect(severe(s, m, learn)).toEqual([]);
    expect(m.moves.filter(Boolean)).toEqual([33]);

    s.set({ box: 0, index: 0 }, m);
    const again = await openSave(s.export(), "x.sav");
    const back = again.get({ box: 0, index: 0 })!;
    expect(severe(again, back, learn)).toEqual([]);
  });

  it("makes a male Mewtwo genderless", async () => {
    const s = await open("za");
    const m = make(s, 150, [94], 100);
    m.genderId = 0;
    expect(severe(s, m, null)).toContain("Mewtwo is genderless");
    expect(legalize(s, m, null)).toBe(true);
    expect(s.gender(m)).toBe("-");
  });

  it("clears Hyper Training that couldn't have happened", async () => {
    const s = await open("swsh");
    const m = make(s, 25, [84], 60);
    m.x.hyperAtk = 1;
    m.ivs[1] = 31;
    expect(legalize(s, m, await loadLearnsets(s))).toBe(true);
    expect(m.x.hyperAtk).toBe(0);
  });
});

describe("ribbons", () => {
  const sev = (s: SaveFile, m: Mon) => check(s, m, null).filter((i) => i.severe).map((i) => i.text);

  it("knows which games give which ribbons", async () => {
    const s = await open("b2w2");
    const m = make(s, 25, [84], 50);
    m.originGame = 21;
    m.ribbons = ["Sinnoh Champion", "Effort"];
    expect(sev(s, m)).toContain("Sinnoh Champion Ribbon can't be earned in any game this Pokémon has been in");
    m.originGame = 12;
    expect(sev(s, m).filter((t) => t.includes("Ribbon"))).toEqual([]);
  });

  it("wants event ribbons on event Pokémon and contest ribbons in order", async () => {
    const s = await open("hgss");
    const m = make(s, 25, [84], 50);
    m.ribbons = ["Classic", "Sinnoh Cool", "Sinnoh Cool Master"];
    m.fateful = false;
    expect(sev(s, m)).toEqual(expect.arrayContaining(["Classic Ribbon only came with event Pokémon", "Sinnoh Cool contest ribbons skip a rank"]));
    m.fateful = true;
    expect(sev(s, m)).not.toContain("Classic Ribbon only came with event Pokémon");
    expect(legalize(s, m, null)).toBe(true);
    expect(m.ribbons).toEqual(["Classic", "Sinnoh Cool"]);
  });

  it("keeps ribbons through a save on Gen 3 and DS games", async () => {
    for (const [kind, ribbons] of [
      ["e", ["Hoenn Cool", "Hoenn Cool Super", "Hoenn Champion", "Effort"]],
      ["hgss", ["Sinnoh Champion", "Legend", "Hoenn Champion", "Sinnoh Tough", "Sinnoh Tough Great"]],
    ] as const) {
      const s = await open(kind);
      const m = make(s, 25, [84], 50);
      m.ribbons = [...ribbons];
      s.set({ box: 0, index: 0 }, m);
      const again = await openSave(s.export(), "x.sav");
      expect([...again.get({ box: 0, index: 0 })!.ribbons].sort()).toEqual([...ribbons].sort());
    }
  });
});

describe("ribbons on 3DS and Switch games", () => {
  const sev = (s: SaveFile, m: Mon) => check(s, m, null).filter((i) => i.severe).map((i) => i.text);

  it("knows Kalos and Alola ribbons and where marks come from", async () => {
    const s = await open("usum");
    const m = make(s, 25, [84], 50);
    m.originGame = 30;
    m.ribbons = ["Kalos Champion", "Alola Champion"];
    expect(sev(s, m)).toEqual(["Kalos Champion Ribbon can't be earned in any game this Pokémon has been in"]);
    m.originGame = 24;
    expect(sev(s, m)).toEqual([]);

    const sw = await open("swsh");
    const n = make(sw, 25, [84], 50);
    n.originGame = 30;
    n.ribbons = ["Rare Mark"];
    expect(sev(sw, n)).toContain("Rare Mark only goes to Pokémon caught in Sword, Shield, Scarlet or Violet");
    n.originGame = 44;
    expect(sev(sw, n)).toEqual([]);
  });

  it("keeps ribbons and marks through a save", async () => {
    for (const [kind, ribbons] of [
      ["oras", ["Kalos Champion", "Contest Star", "Hoenn Champion (ORAS)", "Effort"]],
      ["usum", ["Alola Champion", "Battle Tree Great", "Best Friends"]],
      ["swsh", ["Galar Champion", "Rare Mark", "Slump Mark", "Effort"]],
      ["sv", ["Paldea Champion", "Mightiest Mark", "Lunchtime Mark"]],
      ["bdsp", ["Sinnoh Champion", "Twinkling Star", "Contest Star"]],
      ["za", ["Effort", "Best Friends"]],
    ] as const) {
      const s = await open(kind);
      const m = make(s, 25, [84], 50);
      m.ribbons = [...ribbons];
      s.set({ box: 0, index: 0 }, m);
      const again = await openSave(s.export(), "x.sav");
      expect([...again.get({ box: 0, index: 0 })!.ribbons].sort(), kind).toEqual([...ribbons].sort());
    }
  });
});

describe("things only tools leave behind", () => {
  const cases: [string, string, number, (m: Mon) => void][] = [
    ["a met level without a place", "c", 25, (m) => { m.metLevel = 5; m.metLocation = 0; }],
    ["no time of day", "c", 25, (m) => { m.metLevel = 5; m.metLocation = 10; m.x.metTime = 0; }],
    ["memory ribbon bits", "oras", 25, (m) => { m.x.memoryBits = 1; }],
    ["a feeling that can't go with the memory", "oras", 25, (m) => { m.x.otMemory = 1; m.x.otFeeling = 10; }],
    ["battle ready in its own game", "swsh", 25, (m) => { m.x.battleVersion = 44; }],
    ["the wrong sparkle from the max lair", "swsh", 144, (m) => { m.metLocation = 244; m.pid = (((m.tid ^ m.sid ^ 0x1234) << 16) | 0x1234) >>> 0; }],
  ];
  it.each(cases)("spots and fixes %s", async (_, kind, species, spoil) => {
    const s = await open(kind);
    const learn = await loadLearnsets(s);
    const m = make(s, species, []);
    expect(leftovers(s, m, learn)).toEqual([]);
    spoil(m);
    const found = leftovers(s, m, learn);
    expect(found).toHaveLength(1);
    expect(texts(s, m, learn)).toContain(found[0].text);
    found[0].fix();
    expect(leftovers(s, m, learn)).toEqual([]);
  });

  it("wants egg moves to have come with the egg", async () => {
    const s = await open("oras");
    const learn = await loadLearnsets(s);
    const m = make(s, 133, [33, 273]);
    m.eggLocation = 60002;
    m.metLevel = 1;
    m.relearn = [0, 0, 0, 0];
    expect(leftovers(s, m, learn)).toHaveLength(1);
    leftovers(s, m, learn)[0].fix();
    expect(m.relearn).toContain(273);
    expect(leftovers(s, m, learn)).toEqual([]);
  });

  it("knows Toxtricity's nature picks its form", async () => {
    const s = await open("swsh");
    const m = make(s, 849, []);
    for (const [nature, form] of [[0, 0], [1, 1]]) {
      m.nature = nature;
      m.form = form;
      expect(leftovers(s, m)).toEqual([]);
      m.form = 1 - form;
      expect(leftovers(s, m)).toHaveLength(1);
      leftovers(s, m)[0].fix();
      expect(m.form).toBe(form);
    }
  });

  it("knows roamers from Ruby to LeafGreen lost their IVs", async () => {
    const s = await open("frlg");
    const m = make(s, 244, []);
    Object.assign(m, { originGame: 4, metLevel: 50, metLocation: 101, ivs: [20, 5, 0, 0, 0, 0] });
    expect(leftovers(s, m)).toEqual([]);
    m.ivs = [20, 13, 4, 31, 31, 31];
    expect(leftovers(s, m)).toHaveLength(1);
    leftovers(s, m)[0].fix();
    expect(m.ivs).toEqual([20, 5, 0, 0, 0, 0]);
  });

  it("finds the seed behind Brilliant Diamond's roamers", async () => {
    const { fixSeed, seedIssue } = await import("../src/lib/seeds");
    const s = await open("bdsp");
    const m = make(s, 481, [], 50);
    Object.assign(m, { originGame: 48, metLocation: 359, metLevel: 50, eggLocation: 0xffff, fateful: false, ec: 1, pid: 2, ivs: [31, 31, 31, 1, 2, 3] });
    expect(seedIssue(s, m)).toBe(true);
    fixSeed(s, m);
    expect(seedIssue(s, m)).toBe(false);
    expect(m.ivs.filter((v) => v === 31).length).toBeGreaterThanOrEqual(3);
  });

  it("wants Galarian Weezing out of Galar", async () => {
    const s = await open("swsh");
    const m = make(s, 110, []);
    Object.assign(m, { originGame: 45, eggLocation: 60002, metLocation: 40, metLevel: 1, form: 0 });
    expect(leftovers(s, m).map((l) => l.text)).toEqual(["Weezing from this game always has its regional form"]);
    leftovers(s, m)[0].fix();
    expect(m.form).toBe(1);
    m.form = 0;
    m.x.handler = 1;
    expect(leftovers(s, m)).toEqual([]);
  });

  it("won't have a Gen 1 Dragonite at level 7", async () => {
    const s = await open("r");
    const m = make(s, 149, [], 7);
    s.set({ box: PARTY, index: 0 }, m);
    const there = (await openSave(s.export(), "r.sav")).get({ box: PARTY, index: 0 })!;
    expect(leftovers(s, there).map((l) => l.text)).toEqual(["Dragonite can't be lower than level 55 in Gen 1"]);
    leftovers(s, there)[0].fix();
    expect(there.level).toBe(55);
    expect(leftovers(s, there)).toEqual([]);
  });

  it("keeps those bytes when it saves", async () => {
    for (const [kind, key] of [["oras", "memoryBits"], ["swsh", "battleVersion"]]) {
      const s = await open(kind);
      const m = make(s, 25, []);
      m.x[key] = kind === "oras" ? 2 : 44;
      expect(s.importMon(s.exportMon(m)!)!.x[key]).toBe(m.x[key]);
      m.x[key] = 0;
      expect(s.importMon(s.exportMon(m)!)!.x[key] ?? 0).toBe(0);
    }
  });
});

describe("gen 3/4 rng", () => {
  it("tells game-made PIDs and IVs from made-up ones", async () => {
    const { pidIvMethod, rollMethod1 } = await import("../src/lib/rng");
    const real = rollMethod1(() => true, 0x1234)!;
    expect(pidIvMethod(real.pid, real.ivs)).toBe(1);
    expect(pidIvMethod(0x12345678, [31, 31, 31, 31, 31, 31])).toBe(0);
  });

  it("knows how Colosseum and XD roll, and fixes the ones that aren't", async () => {
    const { cubePattern, rollCube } = await import("../src/lib/rng");
    const real = rollCube(() => true, 0x1234)!;
    expect(cubePattern(real.pid, real.ivs)).toBe(true);
    expect(cubePattern(0x12345678, [31, 31, 31, 31, 31, 31])).toBe(false);

    for (const kind of ["e", "hgss", "oras"]) {
      const s = await open(kind);
      const m = make(s, 197, [33], 40);
      m.originGame = 15;
      m.fateful = true;
      m.pid = m.ec = 0x12345678;
      m.ivs = [31, 31, 31, 31, 31, 31];
      const said = () => check(s, m).filter((i) => i.text.includes("pattern")).length;
      expect(said(), kind).toBe(1);
      const nature = s.nature(m);
      const gender = s.gender(m);
      fixRng(s, m);
      expect(said(), kind).toBe(0);
      expect([s.nature(m), s.gender(m)], kind).toEqual([nature, gender]);

      m.species = 212;
      m.ivs = [0, 0, 0, 0, 0, 0];
      expect(said(), kind).toBe(0);
    }
  });

  it("finds the seed behind a Sword/Shield catch, and rolls a new one when there isn't any", async () => {
    const { fixSeed, raidSeed, seedIssue, wildSeed } = await import("../src/lib/seeds");
    const s = await open("swsh");
    const spoil = (m: Mon) => { m.ec = 0x12345678; m.pid = 0x9abcdef0; m.ivs = [31, 1, 31, 4, 31, 31]; };
    // a wild skwovet on route 1, a raid in a den, one from the max lair, and a shiny on route 1
    for (const [species, at, level, ball, shiny] of [[819, 12, 5, 3, 0], [130, 152, 58, 2, 0], [130, 162, 58, 2, 0], [346, 244, 65, 8, 0], [819, 12, 5, 3, 1]]) {
      const m = make(s, species, [], level);
      Object.assign(m, { originGame: 45, metLocation: at, metLevel: level, ball, eggLocation: 0 });
      spoil(m);
      if (shiny) m.pid = (((m.tid ^ m.sid ^ 0x1234) << 16) | 0x1234) >>> 0;
      const label = `${species} at ${at}`;
      const was = [s.nature(m), s.gender(m), s.isShiny(m), m.abilityNum];
      expect(seedIssue(s, m), label).toBe(true);
      fixSeed(s, m, undefined, 60_000);
      expect(seedIssue(s, m), label).toBe(false);
      expect(wildSeed(m) || raidSeed(m), label).toBe(true);
      expect([s.nature(m), s.gender(m), s.isShiny(m), m.abilityNum], label).toEqual(was);
    }
    // a gift in a plain ball gets left alone
    const gift = make(s, 37, [], 5);
    Object.assign(gift, { originGame: 45, metLocation: 164, metLevel: 5, ball: 4, eggLocation: 0 });
    spoil(gift);
    expect(seedIssue(s, gift)).toBe(false);
  });

  it("sorts out Wurmple's kids on Switch without touching their IVs", async () => {
    for (const kind of ["bdsp", "pla"]) {
      const s = await open(kind);
      const m = make(s, 267, []);
      Object.assign(m, { metLocation: 1, metLevel: 3, ivs: [1, 2, 3, 4, 5, 6], pid: 0x13572468, ec: 0x00070001 });
      expect((m.ec >>> 16) % 10 < 5).toBe(false);
      fixRng(s, m);
      expect((m.ec >>> 16) % 10 < 5, kind).toBe(true);
      expect([m.ivs, m.pid], kind).toEqual([[1, 2, 3, 4, 5, 6], 0x13572468]);
      expect(m.ec).not.toBe(m.pid);
    }
  });

  it("rolls a Gen 5 PID that still fits what you can see", async () => {
    const { gen5PidOk } = await import("../src/lib/rng");
    const { wrongTwin } = await import("../src/lib/leftovers");
    const s = await open("b2w2");
    const learn = await loadLearnsets(s);
    for (const species of [475, 266, 268]) for (let i = 0; i < 6; i++) {
      const m = make(s, species, []);
      m.eggLocation = 0;
      m.pid = (0x10203040 * (i + 3)) >>> 0;
      legalize(s, m, learn);
      const seen = [s.gender(m), s.isShiny(m)];
      fixRng(s, m, true);
      expect(wrongTwin(s, m), `${species}`).toBe(false);
      if (species !== 475) expect(((m.pid >>> 16) % 10) < 5).toBe(species === 266);
      if (!m.eggLocation && m.originGame >= 20) expect(gen5PidOk(m)).toBe(true);
      expect([s.gender(m), s.isShiny(m)]).toEqual(seen);
    }
  });

  it("flags a made-up wild Pokémon and Make Legal rerolls it the game's way", async () => {
    const { pidIvMethod } = await import("../src/lib/rng");
    for (const kind of ["e", "hgss"]) {
      const s = await open(kind);
      const m = make(s, 25, [84], 20);
      m.metLevel = 15;
      m.metLocation = 10;
      m.eggLocation = 0;
      m.eggDate = [0, 0, 0];
      m.fateful = false;
      m.pid = 0x12345678;
      m.ivs = [31, 31, 31, 31, 31, 31];
      s.fixup(m);
      const nature = m.pid % 25;
      const gender = s.gender(m);
      expect(check(s, m, null).find((i) => i.text.startsWith("PID and IVs"))?.severe, kind).toBe(true);
      expect(legalize(s, m, null)).toBe(true);
      expect(pidIvMethod(m.pid, m.ivs), kind).toBe(1);
      expect([m.pid % 25, s.gender(m)]).toEqual([nature, gender]);
      expect(check(s, m, null).some((i) => i.text.startsWith("PID and IVs"))).toBe(false);
    }
  });

  it("leaves eggs and events alone", async () => {
    const s = await open("hgss");
    const m = make(s, 25, [84], 20);
    m.pid = 0x12345678;
    m.ivs = [31, 31, 31, 31, 31, 31];
    m.eggLocation = 2000;
    expect(check(s, m, null).some((i) => i.text.startsWith("PID and IVs"))).toBe(false);
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    m.fateful = true;
    expect(check(s, m, null).some((i) => i.text.startsWith("PID and IVs"))).toBe(false);
  });
});

describe("events", () => {
  const has = (s: SaveFile, m: Mon, start: string) => check(s, m, null).find((i) => i.text.startsWith(start));
  const caught = async (species: number, level: number) => {
    const s = await open("hgss");
    const m = make(s, species, [33], level);
    m.originGame = 12;
    m.metLevel = level;
    m.metLocation = 10;
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    return { s, m };
  };

  it("wants a Cherish Ball Pokémon to be an event Pokémon", async () => {
    const { s, m } = await caught(25, 20);
    m.ball = 16;
    m.fateful = false;
    expect(has(s, m, "Cherish Ball")?.severe).toBe(true);
    expect(legalize(s, m, null)).toBe(true);
    expect(m.ball).toBe(4);
    expect(has(s, m, "Cherish Ball")).toBeUndefined();
  });

  it("wants mythicals marked as event Pokémon", async () => {
    const { s, m } = await caught(492, 30);
    m.fateful = false;
    expect(has(s, m, "Shaymin only comes from events")?.severe).toBe(true);
    expect(legalize(s, m, null)).toBe(true);
    expect(m.fateful).toBe(true);
    expect(has(s, m, "Shaymin only comes from events")).toBeUndefined();
    const darkrai = await caught(491, 50);
    darkrai.m.fateful = false;
    expect(has(darkrai.s, darkrai.m, "Darkrai only")).toBeUndefined();
  });

  it("matches event Pokémon against real events", async () => {
    const { s, m } = await caught(492, 30);
    m.fateful = true;
    m.ball = 2;
    expect(has(s, m, "Doesn't match")).toBeUndefined();
    m.metLevel = 31;
    expect(has(s, m, "Doesn't match")?.severe).toBe(false);
  });
});

describe("event cards", () => {
  const card = (gen: number, species: number, title: string) => cardsFor(gen, species).find((c) => c.title === title)!;
  const fromCard = (s: SaveFile, c: Card, game: number) => {
    const m = make(s, c.sp, [33], Math.max(c.lv, 5));
    Object.assign(m, {
      form: c.form, originGame: game, metLevel: c.met, metLocation: c.loc, eggLocation: c.eggLoc, eggDate: [0, 0, 0], ball: c.ball,
      tid: c.tid < 0 ? m.tid : c.tid, sid: c.sid < 0 ? m.sid : c.sid, otName: c.ot[0] ?? m.otName, otGender: c.otg < 2 ? c.otg : 0, fateful: true, relearn: [...c.relearn], language: c.lang || 2,
    });
    if (c.ivs[0] >= 0xfc && c.ivs[0] <= 0xfe) m.ivs = [31, 31, 31, 31, 31, 31];
    if (c.ability !== 2) m.abilityNum = c.ability === 1 ? 2 : 1;
    if (c.gender < 2) s.setGender(m, c.gender ? "F" : "M");
    if (c.shiny === 2 || c.shiny === 3) s.setShiny(m, c.shiny === 2);
    return m;
  };
  const fits = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /fit the|Matches the/.test(i.text));

  it("names the exact card an event Pokémon came from", async () => {
    const s = await open("xy");
    const m = fromCard(s, card(6, 491, "Wonderland Darkrai"), 24);
    expect(eventCard(s, m)?.title).toBe("Wonderland Darkrai");
    expect(fits(s, m)).toBeUndefined();
    expect(check(s, m, null).find((i) => i.text.startsWith("Doesn't match"))).toBeUndefined();
  });

  it("flags and fixes an event Pokémon that doesn't fit its card", async () => {
    const s = await open("xy");
    const m = fromCard(s, card(6, 491, "Wonderland Darkrai"), 24);
    s.setShiny(m, true);
    m.ball = 4;
    m.relearn = [0, 0, 0, 0];
    expect(fits(s, m)).toEqual({ text: "Doesn't fit the Wonderland Darkrai event: Ball, Shiny, Relearn moves", severe: true });
    expect(eventCard(s, m)).toBeNull();
    expect(legalize(s, m, null)).toBe(true);
    expect(fits(s, m)).toBeUndefined();
    expect(eventCard(s, m)?.title).toBe("Wonderland Darkrai");
    expect(s.isShiny(m)).toBe(false);
    m.relearn = [0, 0, 0, 0];
    expect(legalize(s, m, null)).toBe(true);
    expect(m.relearn).toEqual([566, 0, 0, 0]);
  });

  it("wants a card's Pokémon marked as an event Pokémon", async () => {
    const s = await open("xy");
    const m = fromCard(s, card(6, 491, "Wonderland Darkrai"), 24);
    m.fateful = false;
    expect(fits(s, m)).toEqual({ text: "Matches the Wonderland Darkrai event, but isn't marked as an event Pokémon", severe: true });
    expect(legalize(s, m, null)).toBe(true);
    expect(m.fateful).toBe(true);
  });

  it("doesn't hold HOME's wiped relearn moves against it", async () => {
    const c = card(7, 382, "ウルトラ Shiny Kyogre");
    const usum = await open("usum");
    const m = fromCard(usum, c, 32);
    expect(eventCard(usum, m)).not.toBeNull();
    m.relearn = [0, 0, 0, 0];
    expect(fits(usum, m)?.severe).toBe(true);
    const sv = await open("sv");
    const there = fromCard(sv, c, 32);
    there.relearn = [0, 0, 0, 0];
    expect(fits(sv, there)).toBeUndefined();
    expect(eventCard(sv, there)?.title).toBe(c.title);
  });

  it("knows cards from the newer switch games too", async () => {
    const s = await open("za");
    const c = cardsFor("9a", 280).find((x) => x.title === "Ralts (Gardevoirite)")!;
    const m = fromCard(s, c, 52);
    expect(eventCard(s, m)?.title).toBe("Ralts (Gardevoirite)");
    m.ball = 16;
    expect(fits(s, m)?.text).toBe("Doesn't fit the Ralts (Gardevoirite) event: Ball");
  });

  it("knows gen 3 events, which mostly aren't marked as events", async () => {
    const s = await open("e");
    const m = fromCard(s, card(3, 385, "WSHMKR Jirachi"), 2);
    m.fateful = false;
    expect(eventCard(s, m)?.title).toBe("WSHMKR Jirachi");
    expect(fits(s, m)).toBeUndefined();
  });
});

describe("encounters", () => {
  const wild = async (species: number, at: number, metLevel: number, level = 50) => {
    const s = await open("e");
    const m = make(s, species, [33], level);
    m.originGame = 3;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.fateful = false;
    m.eggLocation = 0;
    return { s, m };
  };
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));

  it("knows what lives where, and at what level", async () => {
    expect(enc(...Object.values(await wild(263, 16, 3)) as [SaveFile, Mon])).toBeUndefined();
    expect(enc(...Object.values(await wild(264, 16, 2)) as [SaveFile, Mon])).toBeUndefined();
    const { s, m } = await wild(263, 16, 30);
    expect(enc(s, m)).toEqual({ text: "Met at level 30, but Route 101 only has it at level 2-3", severe: true });
    expect(legalize(s, m, null)).toBe(true);
    expect([m.metLocation, m.metLevel]).toEqual([16, 3]);
  });

  it("moves a Pokémon to a game it can be caught in", async () => {
    const { s, m } = await wild(150, 16, 5, 70);
    expect(enc(s, m)?.text).toBe("Mewtwo can't be found at Route 101 in Emerald");
    expect(legalize(s, m, null)).toBe(true);
    expect([m.originGame, m.metLevel]).toEqual([4, 70]);
    expect(enc(s, m)).toBeUndefined();
  });
});

describe("platinum encounters", () => {
  it("checks Platinum Pokémon and falls back to Pal Park", async () => {
    const s = await open("pt");
    const m = make(s, 399, [33], 20);
    m.originGame = 12;
    m.metLocation = 16;
    m.metLevel = 2;
    m.eggLocation = 0;
    m.fateful = false;
    const enc = () => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
    expect(enc()).toBeUndefined();
    m.metLevel = 40;
    expect(enc()?.severe).toBe(true);
    const zig = make(s, 360, [33], 20);
    zig.originGame = 12;
    zig.metLocation = 16;
    zig.metLevel = 2;
    zig.eggLocation = 0;
    zig.fateful = false;
    expect(check(s, zig, null).find((i) => /can't be found/.test(i.text))?.severe).toBe(true);
    expect(legalize(s, zig, null)).toBe(true);
    expect([zig.originGame, zig.metLocation, zig.metLevel]).toEqual([3, 55, 20]);
  });
});

describe("heartgold/soulsilver encounters", () => {
  it("flags a starter met in the wrong place and puts it back in New Bark Town", async () => {
    const s = await open("hgss");
    const m = make(s, 153, [33], 20);
    m.originGame = 7;
    m.metLocation = 177;
    m.metLevel = 3;
    m.eggLocation = 0;
    m.fateful = false;
    const enc = () => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
    expect(enc()?.text).toBe("Bayleef can't be found at Route 29 in HeartGold");
    expect(legalize(s, m, null)).toBe(true);
    expect([m.originGame, m.metLocation, m.metLevel]).toEqual([7, 126, 5]);
    expect(enc()).toBeUndefined();
    m.metLocation = 233;
    expect(enc()).toBeUndefined();
  });
});

describe("diamond/pearl encounters", () => {
  const caught = async (species: number, game: number, at: number, metLevel: number, level = 30) => {
    const s = await open("dp");
    const m = make(s, species, [33], level);
    m.originGame = game;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.eggLocation = 0;
    m.fateful = false;
    return { s, m, enc: () => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text)) };
  };

  it("knows the starters come from Lake Verity", async () => {
    expect((await caught(387, 10, 76, 5)).enc()).toBeUndefined();
    expect((await caught(387, 10, 16, 5)).enc()?.severe).toBe(true);
  });

  it("knows version exclusives and moves them to the right game", async () => {
    const { s, m, enc } = await caught(431, 10, 33, 30);
    expect(enc()?.text).toBe("Glameow can't be found at Route 218 in Diamond");
    expect(legalize(s, m, null)).toBe(true);
    expect([m.originGame, m.metLocation, m.metLevel]).toEqual([11, 33, 30]);
    expect(enc()).toBeUndefined();
  });
});

describe("balls", () => {
  const has = (s: SaveFile, m: Mon, re: RegExp) => check(s, m, null).find((i) => re.test(i.text));
  const mon = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 30);
    m.originGame = origin;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    m.fateful = false;
    return { s, m };
  };

  it("knows which balls each game has", async () => {
    const { s, m } = await mon("e", 263, 3, 16, 3);
    m.ball = 24;
    expect(has(s, m, /doesn't exist/)?.text).toBe("Sport Ball doesn't exist in Emerald");
    expect(legalize(s, m, null)).toBe(true);
    expect(m.ball).toBe(4);
  });

  it("wants eggs from older games in a Poké Ball", async () => {
    const { s, m } = await mon("e", 263, 3, 16, 0);
    m.ball = 3;
    expect(has(s, m, /hatch in a Poké Ball/)?.severe).toBe(true);
    legalize(s, m, null);
    expect(m.ball).toBe(4);
  });

  it("ties Safari Balls to the Safari Zone both ways", async () => {
    const away = await mon("e", 263, 3, 16, 3);
    away.m.ball = 5;
    expect(has(away.s, away.m, /Safari Balls only work/)).toBeTruthy();
    const inside = await mon("e", 43, 3, 57, 25);
    inside.m.ball = 4;
    expect(has(inside.s, inside.m, /Only Safari Balls can be used in the Safari Zone/)).toBeTruthy();
    legalize(inside.s, inside.m, null);
    expect(inside.m.ball).toBe(5);
    expect(has(inside.s, inside.m, /Safari/)).toBeUndefined();
  });

  it("ties Sport Balls to the Bug-Catching Contest", async () => {
    const { s, m } = await mon("hgss", 10, 7, 177, 3);
    m.ball = 24;
    expect(has(s, m, /Sport Balls only/)).toBeTruthy();
    m.metLocation = 207;
    expect(has(s, m, /Sport Balls only/)).toBeUndefined();
  });

  it("keeps Hisui balls on Legends: Arceus Pokémon", async () => {
    const { s, m } = await mon("swsh", 25, 44, 6, 5);
    m.ball = 31;
    expect(has(s, m, /Only Legends: Arceus/)).toBeTruthy();
    m.originGame = 47;
    expect(has(s, m, /Only Legends: Arceus/)).toBeUndefined();
  });
});

describe("transfers", () => {
  const has = (s: SaveFile, m: Mon, re: RegExp) => check(s, m, null).find((i) => re.test(i.text));

  it("wants Gen 3 Pokémon in a Gen 4 game to come from Pal Park", async () => {
    const s = await open("hgss");
    const m = make(s, 263, [33], 20);
    m.originGame = 3;
    m.metLocation = 16;
    m.fateful = false;
    expect(has(s, m, /Pal Park/)?.severe).toBe(true);
    legalize(s, m, null);
    expect(m.metLocation).toBe(55);
    expect(has(s, m, /Pal Park/)).toBeUndefined();
  });

  it("wants Gen 4 Pokémon in a Gen 5 game to come from Poké Transfer", async () => {
    const s = await open("b2w2");
    const m = make(s, 399, [33], 20);
    m.originGame = 12;
    m.metLocation = 16;
    m.fateful = false;
    expect(has(s, m, /Poké Transfer/)?.severe).toBe(true);
    legalize(s, m, null);
    expect(m.metLocation).toBe(30001);
  });

  it("wants transferred Gen 3-5 Pokémon to keep their PID as the encryption constant", async () => {
    const s = await open("oras");
    const m = make(s, 495, [33], 20);
    m.originGame = 21;
    m.metLocation = 16;
    m.ec = (m.pid ^ 0x1234) >>> 0;
    expect(has(s, m, /encryption constant/)?.severe).toBe(true);
    legalize(s, m, null);
    expect(m.ec).toBe(m.pid);
  });
});

describe("shiny locks", () => {
  const locked = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be shiny|never shiny/.test(i.text));
  const shiny = async (kind: string, species: number, origin: number, at: number, level: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], Math.max(level, 50));
    m.originGame = origin;
    m.metLocation = at;
    m.metLevel = level;
    m.eggLocation = 0;
    m.fateful = false;
    s.setShiny(m, true);
    return { s, m };
  };

  it("flags a shiny Delta Episode Rayquaza and Make Legal un-shinies it", async () => {
    const { s, m } = await shiny("oras", 384, 27, 316, 70);
    expect(locked(s, m)?.text).toBe("Rayquaza from this encounter in Omega Ruby can't be shiny");
    expect(legalize(s, m, null)).toBe(true);
    expect(s.isShiny(m)).toBe(false);
    expect(locked(s, m)).toBeUndefined();
  });

  it("only locks the exact encounter", async () => {
    const other = await shiny("oras", 384, 27, 316, 50);
    expect(locked(other.s, other.m)).toBeUndefined();
    const event = await shiny("oras", 384, 27, 316, 70);
    event.m.fateful = true;
    expect(locked(event.s, event.m)).toBeUndefined();
  });

  it("locks Galarian birds but not Kanto ones from Dynamax Adventures", async () => {
    const galar = await shiny("swsh", 144, 44, 6, 70);
    galar.m.form = 1;
    expect(locked(galar.s, galar.m)).toBeTruthy();
    galar.m.form = 0;
    expect(locked(galar.s, galar.m)).toBeUndefined();
  });

  it("follows the lock through evolution", async () => {
    const { s, m } = await shiny("swsh", 892, 44, 6, 10);
    expect(locked(s, m)?.text).toMatch(/Urshifu from this encounter/);
  });

  it("knows Dream Radar Pokémon are never shiny", async () => {
    const { s, m } = await shiny("b2w2", 249, 23, 30015, 5);
    expect(locked(s, m)?.text).toBe("Pokémon from the Dream Radar are never shiny");
  });
});

describe("hidden abilities", () => {
  const ha = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /hidden ability/.test(i.text));
  const mon = async (kind: string, species: number, origin: number, gender?: "M" | "F") => {
    const s = await open(kind);
    const m = make(s, species, [33], 50);
    m.originGame = origin;
    m.fateful = false;
    if (gender) m.genderId = gender === "M" ? 0 : 1;
    if (s.gen === 5) s.setAbility(m, (s.info(m) as unknown as { h: number }).h);
    else s.setAbility(m, 4);
    return { s, m };
  };

  it("never lets Gen 3/4 Pokémon have one", async () => {
    const { s, m } = await mon("oras", 399, 12);
    m.metLocation = 30001;
    expect(ha(s, m)?.text).toBe("Pokémon from Gen 3 and 4 games never have their hidden ability");
    expect(legalize(s, m, null)).toBe(true);
    expect(m.abilityNum).not.toBe(4);
    expect(ha(s, m)).toBeUndefined();
  });

  it("knows what Gen 5 never handed out", async () => {
    const { s, m } = await mon("b2w2", 152, 23);
    expect(ha(s, m)?.text).toBe("Chikorita's hidden ability wasn't out yet in Gen 5");
    legalize(s, m, null);
    expect(m.x.hiddenAbility).toBe(0);
  });

  it("knows Gen 5 Kanto starters only had it as males", async () => {
    const female = await mon("b2w2", 1, 23, "F");
    expect(ha(female.s, female.m)?.text).toBe("In Gen 5, Bulbasaur could only have its hidden ability as a male");
    const male = await mon("b2w2", 1, 23, "M");
    expect(ha(male.s, male.m)).toBeUndefined();
  });

  it("tracks releases per generation", async () => {
    const heatran = await mon("usum", 485, 32);
    expect(ha(heatran.s, heatran.m)).toBeTruthy();
    const raikou = await mon("usum", 243, 32);
    expect(ha(raikou.s, raikou.m)).toBeUndefined();
  });
});

describe("egg moves", () => {
  const egg = (t: string[]) => t.find((x) => /from breeding/.test(x));
  const mon = async (kind: string, species: number, moves: number[], origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const learn = (await loadLearnsets(s))!;
    const m = make(s, species, moves, Math.max(metLevel, 20));
    m.originGame = origin;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.eggLocation = 0;
    m.eggDate = [0, 0, 0];
    m.fateful = false;
    return { s, m, learn };
  };

  it("flags breeding-only moves on a caught Pokémon and Make Legal drops them", async () => {
    const { s, m, learn } = await mon("hgss", 403, [33, 423], 12, 17, 4);
    expect(egg(texts(s, m, learn))).toBe("Shinx only gets Ice Fang from breeding, but it wasn't hatched");
    m.eggLocation = 2000;
    expect(egg(texts(s, m, learn))).toBeUndefined();
    m.eggLocation = 0;
    expect(legalize(s, m, learn)).toBe(true);
    expect(m.moves).toEqual([33, 0, 0, 0]);
  });

  it("allows the moves outbreak Pokémon come with", async () => {
    const outbreak = await mon("e", 273, [117, 106, 73], 3, 17, 3);
    expect(egg(texts(outbreak.s, outbreak.m, outbreak.learn))).toBeUndefined();
    const wild = await mon("e", 273, [117, 106, 73], 3, 18, 3);
    expect(egg(texts(wild.s, wild.m, wild.learn))).toBe("Seedot only gets Leech Seed from breeding, but it wasn't hatched");
  });

  it("allows the Dragon's Den Dratini's Extreme Speed", async () => {
    const { s, m, learn } = await mon("hgss", 147, [245, 86], 7, 222, 15);
    expect(egg(texts(s, m, learn))).toBeUndefined();
  });
});

describe("sword/shield encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 50);
    m.originGame = origin;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.eggLocation = 0;
    m.fateful = false;
    return { s, m };
  };

  it("checks routes and leaves raid dens open", async () => {
    const ok = await caught("swsh", 819, 44, 12, 3);
    expect(enc(ok.s, ok.m)).toBeUndefined();
    const bad = await caught("swsh", 887, 44, 12, 3);
    expect(enc(bad.s, bad.m)?.text).toBe("Dragapult can't be found at Route 1 in Sword");
    const raid = await caught("swsh", 887, 44, 122, 50);
    expect(enc(raid.s, raid.m)).toBeUndefined();
  });

  it("moves a version exclusive to the right game", async () => {
    const { s, m } = await caught("swsh", 246, 44, 12, 30);
    expect(enc(s, m)?.text).toBe("Larvitar can't be found at Route 1 in Sword");
    expect(legalize(s, m, null)).toBe(true);
    expect(m.originGame).toBe(45);
    expect(enc(s, m)).toBeUndefined();
  });

  it("knows the Max Lair line-up and only warns at a den for raid-only events", async () => {
    const lair = await caught("swsh", 41, 44, 244, 65);
    expect(enc(lair.s, lair.m)?.severe).toBe(true);
    const legend = await caught("swsh", 250, 44, 244, 70);
    expect(enc(legend.s, legend.m)).toBeUndefined();
    const event = await caught("swsh", 2, 45, 124, 50);
    expect(enc(event.s, event.m)).toMatchObject({ text: "Ivysaur can't be found at Dappled Grove in Shield", severe: false });
    const low = await caught("swsh", 887, 44, 122, 5);
    expect(enc(low.s, low.m)?.severe).toBe(true);
  });

  it("keeps checking after they move to Scarlet/Violet", async () => {
    const { s, m } = await caught("sv", 887, 44, 12, 3);
    expect(enc(s, m)?.text).toBe("Dragapult can't be found where it was met in Sword");
  });
});

describe("hatched balls", () => {
  it("never puts a hatched Pokémon in a Master Ball", async () => {
    const s = await open("swsh");
    const m = make(s, 810, [33], 20);
    m.originGame = 44;
    m.eggLocation = 60002;
    m.fateful = false;
    m.ball = 1;
    const has = () => check(s, m, null).find((i) => /Hatched Pokémon can't be in/.test(i.text));
    expect(has()?.text).toBe("Hatched Pokémon can't be in a Master Ball");
    legalize(s, m, null);
    expect(m.ball).toBe(4);
    expect(has()).toBeUndefined();
  });
});

describe("side game moves", () => {
  const cannot = (t: string[]) => t.find((x) => /cannot learn/.test(x));
  it.each([["bdsp", 387, 48], ["pla", 722, 47], ["lgpe", 25, 42], ["za", 152, 52]])("checks moves in %s", async (kind, species, origin) => {
    const s = await open(kind as string);
    const learn = await loadLearnsets(s);
    const m = make(s, species as number, [33], 30);
    m.moves = [89, 0, 0, 0];
    m.originGame = origin as number;
    expect(cannot(texts(s, m, learn))).toMatch(/cannot learn Earthquake/);
    m.originGame = 44;
    expect(cannot(texts(s, m, learn))).toBeUndefined();
  });
});

describe("gift shiny locks", () => {
  const locked = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be shiny/.test(i.text));
  it("locks the Postwick starters but not wild ones", async () => {
    const s = await open("swsh");
    const m = make(s, 810, [33], 20);
    m.originGame = 44;
    m.metLocation = 6;
    m.metLevel = 5;
    m.eggLocation = 0;
    m.fateful = false;
    s.setShiny(m, true);
    expect(locked(s, m)).toBeTruthy();
    m.metLocation = 12;
    expect(locked(s, m)).toBeUndefined();
  });

  it("locks Let's Go partners by form", async () => {
    const s = await open("lgpe");
    const m = make(s, 133, [33], 20);
    m.originGame = 43;
    m.fateful = false;
    s.setShiny(m, true);
    m.form = 1;
    expect(locked(s, m)).toBeTruthy();
    m.form = 0;
    expect(locked(s, m)).toBeUndefined();
  });
});

describe("tera types", () => {
  const tera = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /Tera Type/.test(i.text));
  const mon = async (species: number, origin: number, orig: number) => {
    const s = await open("sv");
    const m = make(s, species, [33], 50);
    m.originGame = origin;
    m.fateful = false;
    m.eggLocation = 0;
    m.x.teraOrig = orig;
    m.x.teraOver = 19;
    return { s, m };
  };

  it("keeps Terapagos Stellar and Ogerpon on its mask", async () => {
    const t = await mon(1024, 50, 0);
    expect(tera(t.s, t.m)?.text).toBe("Terapagos's Tera Type is always Stellar");
    legalize(t.s, t.m, null);
    expect(t.m.x.teraOrig).toBe(99);
    const o = await mon(1017, 50, 10);
    o.m.form = 2;
    expect(tera(o.s, o.m)?.text).toBe("Ogerpon's Tera Type always matches its mask");
    o.m.x.teraOrig = 9;
    expect(tera(o.s, o.m)).toBeUndefined();
  });

  it("wants transferred Pokémon on one of their own types", async () => {
    const home = await mon(6, 44, 10);
    expect(tera(home.s, home.m)?.text).toBe("Pokémon brought in from other games get one of their own types as their Tera Type");
    home.m.x.teraOrig = 2;
    expect(tera(home.s, home.m)).toBeUndefined();
    const wild = await mon(6, 50, 10);
    expect(tera(wild.s, wild.m)).toBeUndefined();
  });
});

describe("trainer", () => {
  it("wants your own Pokémon to have your trainer gender", async () => {
    const s = await open("e");
    const m = s.blank();
    m.otGender = s.trainer.gender ? 0 : 1;
    const has = () => check(s, m, null).find((i) => /trainer gender/.test(i.text));
    expect(has()?.severe).toBe(true);
    legalize(s, m, null);
    expect(m.otGender).toBe(s.trainer.gender);
    expect(has()).toBeUndefined();
  });
});

describe("memories", () => {
  it("clears a handler memory on a Pokémon nobody else has handled", async () => {
    const s = await open("oras");
    const m = s.blank();
    m.x.htMemory = 4;
    m.x.htIntensity = 3;
    const has = () => check(s, m, null).find((i) => /handler it never had/.test(i.text));
    expect(has()?.severe).toBe(true);
    legalize(s, m, null);
    expect([m.x.htMemory, m.x.htIntensity]).toEqual([0, 0]);
    expect(has()).toBeUndefined();
  });
});

describe("bdsp encounters", () => {
  it("knows BDSP version exclusives and fixes them", async () => {
    const s = await open("bdsp");
    const m = make(s, 431, [33], 30);
    m.originGame = 48;
    m.metLocation = 400;
    m.metLevel = 29;
    m.eggLocation = 0xffff;
    m.fateful = false;
    const enc = () => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
    expect(enc()?.text).toBe("Glameow can't be found at Route 218 in Brilliant Diamond");
    expect(legalize(s, m, null)).toBe(true);
    expect(m.originGame).toBe(49);
    expect(enc()).toBeUndefined();
    expect(s.lists.locations.find(([v]) => v === 438)?.[1]).toBe("Floaroma Town");
  });
});

describe("gen 7 encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 60);
    m.originGame = origin;
    m.metLocation = at;
    m.metLevel = metLevel;
    m.eggLocation = 0;
    m.fateful = false;
    return { s, m };
  };

  it("checks Alola and allows a little SOS level drift", async () => {
    expect(enc(...Object.values(await caught("usum", 731, 32, 6, 3)) as [SaveFile, Mon])).toBeUndefined();
    expect(enc(...Object.values(await caught("usum", 359, 32, 146, 48)) as [SaveFile, Mon])).toBeUndefined();
    const high = await caught("usum", 359, 32, 146, 60);
    expect(enc(high.s, high.m)?.text).toMatch(/Mount Lanakila only has it at level/);
    const wrong = await caught("usum", 445, 32, 6, 3);
    expect(enc(wrong.s, wrong.m)?.text).toBe("Garchomp can't be found at Route 1 in Ultra Sun");
  });

  it("keeps checking after they move to Scarlet/Violet", async () => {
    const { s, m } = await caught("sv", 445, 30, 6, 3);
    expect(enc(s, m)?.text).toBe("Garchomp can't be found where it was met in Sun");
  });
});

describe("gen 5 pids", () => {
  const pidIssue = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => i.text.includes("Gen 5 games make wild"));
  const wild = async () => {
    const s = await open("b2w2");
    const m = make(s, 504, [33], 12);
    m.metLocation = 18;
    m.metLevel = 12;
    m.fateful = false;
    m.eggLocation = 0;
    m.x.hiddenAbility = 0;
    const odd = (m.tid ^ m.sid ^ m.pid) & 1;
    return { s, m, odd };
  };

  it("flags a wild one missing the top bit rule and fixes it", async () => {
    const { s, m, odd } = await wild();
    m.pid = (odd ? m.pid & 0x7fffffff : m.pid | 0x80000000) >>> 0;
    expect(pidIssue(s, m)?.severe).toBe(true);
    const shiny = s.isShiny(m), gender = s.gender(m);
    legalize(s, m, null);
    expect(pidIssue(s, m)).toBeUndefined();
    expect(s.isShiny(m)).toBe(shiny);
    expect(s.gender(m)).toBe(gender);
  });

  it("leaves starters and gifts alone", async () => {
    const { s, m, odd } = await wild();
    s.setSpecies(m, 495);
    m.metLocation = 117;
    m.metLevel = 5;
    m.pid = (odd ? m.pid & 0x7fffffff : m.pid | 0x80000000) >>> 0;
    expect(pidIssue(s, m)).toBeUndefined();
  });
});

describe("pokerus", () => {
  const rus = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => i.text.startsWith("Pokérus"));
  const mon = async (kind: string) => {
    const s = await open(kind);
    return { s, m: make(s, 25, [33], 20) };
  };

  it("knows which strains and day counts the games can make", async () => {
    const { s, m } = await mon("e");
    for (const [b, bad] of [[0x00, false], [0x12, false], [0x10, false], [0x74, false], [0xc1, false], [0xc4, true], [0x13, true], [0x01, true], [0x80, true]] as const) {
      m.pokerus = b;
      expect(!!rus(s, m), `0x${b.toString(16)}`).toBe(bad);
    }
    m.pokerus = 0xc4;
    legalize(s, m, null);
    expect(m.pokerus).toBe(0xc1);
  });

  it("allows the gold/silver strain 0 bug but not strains above 8", async () => {
    const { s, m } = await mon("c");
    m.pokerus = 0x01;
    expect(rus(s, m)).toBeUndefined();
    m.pokerus = 0x81;
    expect(rus(s, m)).toBeUndefined();
    m.pokerus = 0xf4;
    expect(rus(s, m)?.text).toBe("Pokérus strain 15 never shows up in Gold, Silver or Crystal");
    legalize(s, m, null);
    expect(m.pokerus).toBe(0x74);
  });

  it("infects, cures and clears a whole box", async () => {
    const s = await open("hgss");
    const mons = [25, 133, 147].map((sp) => make(s, sp, [33], 20));
    expect(applyBatch(s, mons, { pokerus: "infected" })).toBe(3);
    for (const m of mons) {
      expect(m.pokerus & 15).toBe(((m.pokerus >> 4) & 3) + 1);
      expect(rus(s, m)).toBeUndefined();
    }
    applyBatch(s, mons, { pokerus: "cured" });
    expect(mons.every((m) => m.pokerus && !(m.pokerus & 15) && !rus(s, m))).toBe(true);
    applyBatch(s, mons, { pokerus: "none" });
    expect(mons.every((m) => m.pokerus === 0)).toBe(true);
  });
});

describe("gen 5 encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 70);
    Object.assign(m, { originGame: origin, metLocation: at, metLevel, eggLocation: 0, fateful: false });
    return { s, m };
  };

  it("checks unova wild tables, swarms, statics and roamers", async () => {
    let c = await caught("b2w2", 504, 23, 124, 3);
    expect(enc(c.s, c.m)).toBeUndefined();
    c = await caught("b2w2", 445, 23, 124, 3);
    expect(enc(c.s, c.m)?.text).toBe("Garchomp can't be found at Route 19 in Black 2");
    c = await caught("b2w2", 311, 23, 19, 49);
    expect(enc(c.s, c.m)).toBeUndefined();
    c = await caught("b2w2", 312, 23, 19, 49);
    expect(enc(c.s, c.m)).toBeDefined();
    c = await caught("b2w2", 377, 23, 150, 65);
    expect(enc(c.s, c.m)).toBeUndefined();
    c = await caught("b2w2", 641, 21, 16, 40);
    expect(enc(c.s, c.m)).toBeUndefined();
  });

  it("leaves N's pokemon alone", async () => {
    const c = await caught("b2w2", 535, 23, 33, 13);
    c.m.metLevel = 90;
    expect(enc(c.s, c.m)).toBeDefined();
    c.m.x.nSparkle = 1;
    expect(enc(c.s, c.m)).toBeUndefined();
  });
});

describe("x/y encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 70);
    Object.assign(m, { originGame: origin, metLocation: at, metLevel, eggLocation: 0, fateful: false });
    return { s, m };
  };

  it("checks kalos tables, ambushes and fossils", async () => {
    let c = await caught("oras", 659, 24, 12, 3);
    expect(enc(c.s, c.m)).toBeUndefined();
    c = await caught("oras", 445, 24, 12, 3);
    expect(enc(c.s, c.m)?.text).toBe("Garchomp can't be found at Route 2 in X");
    c = await caught("oras", 528, 25, 132, 17);
    expect(enc(c.s, c.m)).toBeUndefined();
    c = await caught("oras", 697, 25, 44, 20);
    expect(enc(c.s, c.m)).toBeUndefined();
  });

  it("keeps checking after bank and home", async () => {
    const c = await caught("sv", 445, 24, 12, 3);
    expect(enc(c.s, c.m)?.text).toBe("Garchomp can't be found where it was met in X");
  });
});

describe("omega ruby/alpha sapphire encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (species: number, origin: number, at: number, metLevel: number) => {
    const s = await open("oras");
    const m = make(s, species, [33], 70);
    Object.assign(m, { originGame: origin, metLocation: at, metLevel, eggLocation: 0, fateful: false });
    return { s, m };
  };

  it("checks hoenn tables and dexnav, with only a level floor", async () => {
    expect(enc(...Object.values(await caught(570, 27, 204, 2)) as [SaveFile, Mon])).toBeUndefined();
    expect(enc(...Object.values(await caught(570, 27, 204, 20)) as [SaveFile, Mon])).toBeUndefined();
    const low = await caught(263, 27, 204, 1);
    expect(enc(low.s, low.m)?.text).toMatch(/Route 101 only has it at level/);
    const wrong = await caught(445, 26, 204, 5);
    expect(enc(wrong.s, wrong.m)?.text).toBe("Garchomp can't be found at Route 101 in Alpha Sapphire");
    expect(enc(...Object.values(await caught(483, 26, 348, 50)) as [SaveFile, Mon])).toBeUndefined();
  });
});

describe("let's go encounters", () => {
  const enc = (s: SaveFile, m: Mon) => check(s, m, null).find((i) => /can't be found|only has it/.test(i.text));
  const caught = async (kind: string, species: number, origin: number, at: number, metLevel: number) => {
    const s = await open(kind);
    const m = make(s, species, [33], 60);
    Object.assign(m, { originGame: origin, metLocation: at, metLevel, eggLocation: 0, fateful: false });
    return enc(s, m)?.text;
  };

  it("checks kanto tables, version exclusives and the one level over", async () => {
    expect(await caught("lgpe", 10, 42, 39, 4)).toBeUndefined();
    expect(await caught("lgpe", 25, 42, 39, 7)).toBeUndefined();
    expect(await caught("lgpe", 41, 42, 40, 12)).toMatch(/Mt. Moon only has it at level 5-10/);
    expect(await caught("lgpe", 43, 42, 3, 3)).toBeUndefined();
    expect(await caught("lgpe", 43, 43, 3, 3)).toBe("Oddish can't be found at Route 1 in Let's Go, Eevee!");
    expect(await caught("lgpe", 69, 43, 3, 3)).toBeUndefined();
    expect(await caught("lgpe", 74, 42, 41, 12)).toMatch(/Rock Tunnel only has it at level 16-23/);
  });

  it("knows statics, gifts, flyers and combo spawns", async () => {
    expect(await caught("lgpe", 150, 42, 46, 70)).toBeUndefined();
    expect(await caught("lgpe", 150, 42, 3, 50)).toBe("Mewtwo can't be found at Route 1 in Let's Go, Pikachu!");
    expect(await caught("lgpe", 144, 43, 44, 50)).toBeUndefined();
    expect(await caught("lgpe", 6, 42, 26, 14)).toBeUndefined();
    expect(await caught("lgpe", 18, 43, 20, 45)).toBeUndefined();
    expect(await caught("lgpe", 3, 42, 39, 4)).toBeUndefined();
    expect(await caught("lgpe", 131, 43, 22, 37)).toBeUndefined();
    expect(await caught("lgpe", 131, 43, 40, 30)).toMatch(/Mt. Moon only has it at level/);
  });

  it("make legal keeps it in let's go", async () => {
    const s = await open("lgpe");
    const m = make(s, 43, [33], 60);
    Object.assign(m, { originGame: 43, metLocation: 3, metLevel: 3, eggLocation: 0, fateful: false });
    legalize(s, m, null);
    expect([42, 43]).toContain(m.originGame);
    expect(m.metLocation).toBeLessThan(60);
    expect(check(s, m, null).find((i) => /can't be found|only has it/.test(i.text))).toBeUndefined();
  });

  it("keeps checking after home", async () => {
    expect(await caught("swsh", 43, 43, 3, 3)).toBe("Oddish can't be found where it was met in Let's Go, Eevee!");
    expect(await caught("swsh", 16, 42, 3, 3)).toBeUndefined();
  });
});

describe("opening odd files", () => {
  it("says when a save is empty instead of calling it unrecognized", async () => {
    await expect(openSave(new Uint8Array(0x6be00), "main")).rejects.toThrow("This save is empty. Start the game, save once, then try again.");
    await expect(openSave(new Uint8Array(0x6be00).fill(0xff), "main")).rejects.toThrow("This save is empty");
    await expect(openSave(new Uint8Array(1234).fill(7), "x.sav")).rejects.toThrow("Unrecognized save file (1,234 bytes)");
  });
});

describe("bug hunt follow-ups", () => {
  it("flags battle-only forms and stray form numbers, but not scatterbug patterns", async () => {
    const s = await open("usum");
    const mega = make(s, 6, [33], 50);
    mega.form = s.formOptions(mega).find(([, l]) => /^Mega/.test(l))![0];
    expect(texts(s, mega, null)).toContain("That form only exists during battle");
    legalize(s, mega, null);
    expect(mega.form).toBe(0);
    const stray = make(s, 1, [33], 50);
    stray.form = 3;
    expect(texts(s, stray, null)).toContain("Form does not exist for this species");
    const bug = make(s, 664, [33], 10);
    bug.form = 9;
    expect(texts(s, bug, null).filter((x) => /Form/.test(x))).toEqual([]);
  });

  it("knows kenya keeps the same pid every time", async () => {
    const s = await open("hgss");
    const m = make(s, 21, [64], 20);
    Object.assign(m, { pid: 0x6b5e, tid: 1001, ivs: [15, 20, 15, 20, 20, 20], originGame: 7, metLocation: 2000, eggLocation: 0 });
    expect(rngIssue(s, m)).toBeNull();
  });

  it("lets a let's go pokemon keep its let's go moves after moving up", async () => {
    const s = await open("swsh");
    const learn = await loadLearnsets(s);
    const m = make(s, 1, [29], 30);
    Object.assign(m, { originGame: 42, metLocation: 3, metLevel: 30 });
    expect(texts(s, m, learn).filter((x) => /Headbutt/.test(x))).toEqual([]);
  });

  it("round-trips cosmetic forms through showdown", async () => {
    const s = await open("hgss");
    const m = s.blank();
    s.setSpecies(m, 201);
    m.form = 1;
    const back = s.blank();
    applyShowdown(s, back, parseShowdown(toShowdown(s, m))[0]);
    expect(back.form).toBe(1);
  });
});

describe("bug hunt follow-ups, round 2", () => {
  it("keeps scatterbug's pattern when make legal fixes something else", async () => {
    for (const kind of ["usum", "sv"]) {
      const s = await open(kind);
      const learn = await loadLearnsets(s);
      const m = make(s, 664, [33], 10);
      m.form = 9;
      m.evs = [255, 255, 255, 255, 255, 255];
      legalize(s, m, learn);
      expect(m.form).toBe(9);
    }
  });

  it("round-trips unown ! and ? through showdown", async () => {
    for (const kind of ["hgss", "b2w2", "usum"]) {
      const s = await open(kind);
      for (const form of [26, 27]) {
        const m = s.blank();
        s.setSpecies(m, 201);
        m.form = form;
        const text = toShowdown(s, m);
        expect(text.split("\n")[0]).toMatch(form === 26 ? /^Unown-Exclamation/ : /^Unown-Question/);
        const back = s.blank();
        applyShowdown(s, back, parseShowdown(text)[0]);
        expect(back.form).toBe(form);
        const old = s.blank();
        applyShowdown(s, old, parseShowdown(form === 26 ? "Unown-!" : "Unown-?")[0]);
        expect(old.form).toBe(form);
      }
    }
  });
});

describe("crystal catch data", () => {
  const caught = async (kind: string, species: number, at: number, metLevel: number, level = 30) => {
    const s = await open(kind);
    const m = make(s, species, [33], level);
    m.metLocation = at;
    m.metLevel = metLevel;
    return { s, m };
  };
  const issue = (s: SaveFile, m: Mon) => check(s, m, null).map((i) => i.text).filter((x) => /found|only has it/.test(x));

  it("only crystal shows met fields", async () => {
    expect((await open("c")).has("met")).toBe(true);
    expect((await open("g")).has("met")).toBe(false);
  });

  it("passes real catches, gifts and hatches", async () => {
    for (const [sp, at, lv] of [[161, 2, 3], [18, 2, 2], [158, 1, 5], [133, 16, 20], [224, 39, 40], [243, 21, 40], [213, 30, 15], [0, 0, 0]]) {
      const { s, m } = await caught("c", sp || 25, at, lv);
      expect(issue(s, m), `${sp}`).toEqual([]);
    }
    for (const [at, lv] of [[126, 0], [127, 5], [16, 1], [0, 0]]) {
      const { s, m } = await caught("c", 150, at, lv, 70);
      expect(issue(s, m), `${at}`).toEqual([]);
    }
  });

  it("flags the wrong place or level and fixes it", async () => {
    const { s, m } = await caught("c", 161, 2, 30);
    expect(issue(s, m)).toEqual(["Met at level 30, but Route 29 only has it at level 2-3"]);
    legalize(s, m, null);
    expect(issue(s, m)).toEqual([]);
    expect(m.metLevel).toBeLessThanOrEqual(m.level);

    const odd = await caught("c", 150, 2, 30, 70);
    expect(issue(odd.s, odd.m)).toEqual(["Mewtwo can't be found at Route 29 in Crystal"]);
    legalize(odd.s, odd.m, null);
    expect([odd.m.metLocation, odd.m.metLevel]).toEqual([0, 0]);
    expect(issue(odd.s, odd.m)).toEqual([]);
  });

  it("checks crystal catches sitting in gold and silver too", async () => {
    const { s, m } = await caught("g", 150, 2, 30, 70);
    expect(issue(s, m)).toEqual(["Mewtwo can't be found at Route 29 in Crystal"]);
  });

  it("keeps catch data through a save and drops it on transfer", async () => {
    const { s, m } = await caught("c", 161, 2, 3);
    m.x.metTime = 3;
    m.otGender = 1;
    m.dirty = true;
    s.boxes[0].slots[0] = m;
    const again = await openSave(s.export(), "x.sav");
    const back = again.boxes[0].slots[0]!;
    expect([back.metLocation, back.metLevel, back.x.metTime, back.otGender]).toEqual([2, 3, 3, 1]);

    const red = await open("r");
    const { mon } = adopt(red, again, make(red, 25, [33], 20));
    expect([mon!.metLocation, mon!.metLevel, mon!.otGender]).toEqual([0, 0, 0]);
  });
});

describe("scarlet/violet encounters", () => {
  const wildSV = async (species: number, at: number, origin = 50, level = 30) => {
    const s = await open("sv");
    const m = make(s, species, [33], 50);
    Object.assign(m, { originGame: origin, metLocation: at, metLevel: level, eggLocation: 0, fateful: false });
    return { s, m };
  };

  it("knows paldea, kitakami and blueberry", async () => {
    for (const [sp, at, level] of [[906, 80, 5], [25, 6, 12], [1007, 124, 68], [1017, 158, 70], [1024, 124, 85], [999, 20, 10]] as const) {
      const { s, m } = await wildSV(sp, at, 50, level);
      expect(encounterIssue(s, m), `${sp}@${at}`).toBeNull();
    }
    const raid = await wildSV(6, 30024);
    expect(encounterIssue(raid.s, raid.m)).toBeNull();
  });

  it("knows how high they get", async () => {
    const odd = await wildSV(132, 28, 51, 39);
    expect(encounterIssue(odd.s, odd.m)).toMatchObject({ text: "Met at level 39, but West Province (Area Three) only has it at level 28-35", severe: true });
    const one = await wildSV(48, 30, 50, 1);
    expect(encounterIssue(one.s, one.m)).toMatchObject({ severe: true });
    const starter = await wildSV(912, 12, 51, 12);
    expect(encounterIssue(starter.s, starter.m)?.text).toBe("Met at level 12, but South Province (Area Two) only has it at level 5");
  });

  it("puts one somewhere real when asked to", async () => {
    const { s, m } = await wildSV(912, 12, 51, 12);
    legalize(s, m, await loadLearnsets(s));
    expect([m.metLocation, m.metLevel, m.originGame]).toEqual([80, 5, 51]);
    expect(encounterIssue(s, m)).toBeNull();
  });

  it("lets version exclusives through since events swapped them", async () => {
    const { s, m } = await wildSV(371, 18, 50);
    expect(encounterIssue(s, m)).toBeNull();
  });

  it("flags species from another region", async () => {
    const { s, m } = await wildSV(4, 20);
    expect(encounterIssue(s, m)).toMatchObject({ severe: true });
  });

  it("flags species sv never has outside raids and gifts", async () => {
    const { s, m } = await wildSV(487, 14, 51);
    expect(encounterIssue(s, m)).toMatchObject({ text: "Giratina can't be found at South Province (Area Four) in Violet", severe: true });
  });
});
