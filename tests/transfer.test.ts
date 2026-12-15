import { describe, expect, it } from "vitest";
import { openSave, PARTY, type Mon, type SaveFile } from "../src/lib";
import { adopt, restore, snapshot } from "../src/lib/transfer";
import { check } from "../src/lib/check";
import { placeEncounter } from "../src/lib/encounters";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), `${kind}.sav`);

function sample(s: SaveFile, species: number) {
  const m = s.blank();
  s.setSpecies(m, species);
  s.setLevel(m, 64);
  m.nickname = s.cleanText("Buddy", s.nickLen);
  m.isNicknamed = true;
  s.setMove(m, 0, 33);
  s.setMove(m, 1, 45);
  s.setPPUps(m, 1, 2);
  m.otName = s.cleanText("ASH", s.otLen);
  m.tid = 4242;
  s.fixup(m);
  if (s.nature(m) >= 0) s.setNature(m, 13);
  if (s.gen >= 2) s.setShiny(m, true);
  m.dirty = true;
  s.fixup(m);
  return m;
}

const PAIRS: [string, string][] = [
  ["r", "c"], ["c", "r"], ["r", "e"], ["c", "usum"], ["e", "hgss"], ["frlg", "b2w2"], ["hgss", "bw"], ["b2w2", "oras"],
  ["oras", "usum"], ["usum", "swsh"], ["swsh", "sv"], ["sv", "swsh"], ["e", "sv"], ["hgss", "bdsp"], ["usum", "lgpe"],
  ["sv", "za"], ["swsh", "pla"], ["sv", "e"], ["usum", "r"],
];

describe("moving Pokémon between games", () => {
  it.each(PAIRS)("%s to %s", async (a, b) => {
    const from = await open(a);
    const to = await open(b);
    const src = sample(from, 25);
    const { mon, reason } = adopt(from, to, src);
    expect(reason).toBeUndefined();
    const m = mon!;
    expect(m.species).toBe(25);
    expect(m.level).toBe(64);
    expect(m.nickname.toLowerCase()).toBe("buddy");
    expect(m.otName).toBe("ASH");
    expect(m.tid).toBe(4242);
    expect(m.moves.slice(0, 2)).toEqual([33, 45]);
    expect(m.ppUps[1]).toBe(2);
    if (from.nature(src) >= 0 && to.nature(m) >= 0) expect(to.nature(m)).toBe(13);
    if (from.gen >= 2 && to.gen >= 2) expect(to.isShiny(m)).toBe(true);
    if (to.gen >= 2 && to.canSetGender(m) && from.gender(src) !== "-") expect(to.gender(m)).toBe(from.gender(src));

    to.set({ box: PARTY, index: 0 }, m);
    to.set({ box: 0, index: 0 }, adopt(from, to, src).mon!);
    const again = await openSave(to.export(), "x.sav");
    expect(again.checksOk).toBe(true);
    for (const got of [again.party[0], again.boxes[0].slots[0]!]) {
      expect(got.bad).toBe(false);
      expect([got.species, got.level, got.tid]).toEqual([25, 64, 4242]);
      if (from.gen >= 2 && to.gen >= 2) expect(again.isShiny(got)).toBe(true);
    }
  });

  it("copies directly within the same format and refuses species the game lacks", async () => {
    const e = await open("e");
    const frlg = await open("frlg");
    const src = sample(e, 384);
    const same = adopt(e, frlg, src).mon!;
    expect(same).not.toBe(src);
    expect(same.pid).toBe(src.pid);
    const sv = await open("sv");
    const r = await open("r");
    const modern = sample(sv, 906);
    expect(adopt(sv, r, modern)).toMatchObject({ mon: null });
    expect(adopt(sv, r, modern).reason).toContain("Red");
  });

  it("says when a held item gets left behind, even in a game with no items at all", async () => {
    const e = await open("e");
    const src = sample(e, 25);
    src.item = [...e.data.items].find(([, l]) => l === "Light Ball")![0];
    const got = adopt(e, await open("r"), src);
    expect(got.mon?.item ?? 0).toBe(0);
    expect(got.dropped).toContain("Light Ball");
  });

  it("keeps a nickname the game says is a nickname, even when it's just the name in odd caps", async () => {
    for (const name of ["Buddy", "pIkAcHu", "PikaChu(1)", "Pikachu"]) {
      let oras = await open("oras");
      const m = sample(oras, 25);
      m.nickname = oras.cleanText(name, oras.nickLen);
      m.isNicknamed = true;
      oras.set({ box: 0, index: 0 }, m);
      oras = await openSave(oras.export(), "a.sav");
      const usum = await open("usum");
      usum.set({ box: 0, index: 0 }, adopt(oras, usum, oras.get({ box: 0, index: 0 })!).mon);
      const back = (await openSave(usum.export(), "b.sav")).get({ box: 0, index: 0 })!;
      expect([back.nickname, back.isNicknamed]).toEqual([name, true]);
    }
    const oras = await open("oras");
    const plain = sample(oras, 25);
    plain.nickname = oras.defaultName(25);
    plain.isNicknamed = false;
    expect(adopt(oras, await open("usum"), plain).mon?.isNicknamed).toBe(false);
  });

  it("keeps where it was met between switch games and gives it a tera type of its own in scarlet and violet", async () => {
    const swsh = await open("swsh");
    const m = swsh.blank();
    swsh.setSpecies(m, 93);
    swsh.setLevel(m, 30);
    swsh.setMove(m, 0, 33);
    placeEncounter(swsh, m);
    m.dirty = true;
    swsh.fixup(m);
    const before = new Set(check(swsh, m, null).filter((i) => i.severe).map((i) => i.text));
    const sv = await open("sv");
    const got = adopt(swsh, sv, m).mon!;
    expect([got.metLocation, got.metLevel, got.originGame]).toEqual([m.metLocation, m.metLevel, m.originGame]);
    expect(check(sv, got, null).filter((i) => i.severe && !before.has(i.text)).map((i) => i.text)).toEqual([]);
  });

  it("won't turn an egg into a hatched Pokémon called EGG", async () => {
    const e = await open("e");
    const egg = sample(e, 172);
    egg.isEgg = true;
    expect(adopt(e, await open("frlg"), egg).mon?.isEgg).toBe(true);
    for (const kind of ["dp", "sv", "c"]) {
      const got = adopt(e, await open(kind), egg);
      expect(got.mon).toBeNull();
      expect(got.reason).toBe("Eggs can only be pasted into the same kind of game");
    }
  });
});

describe("portable snapshots", () => {
  const traits = (s: SaveFile, m: Mon) => ({
    species: m.species, form: m.form, nickname: m.nickname, level: m.level, moves: m.moves, ppUps: m.ppUps, ivs: m.ivs, evs: m.evs,
    nature: s.nature(m), shiny: s.isShiny(m), gender: s.gender(m), ability: s.abilityValue(m), item: m.item, ball: m.ball,
    otName: m.otName, tid: m.tid, sid: m.sid, metLevel: m.metLevel, language: m.language, originGame: m.originGame, friendship: m.friendship,
  });

  it.each(PAIRS)("a snapshot from %s stored as json rebuilds the same %s Pokémon as a direct move", async (a, b) => {
    const from = await open(a);
    const to = await open(b);
    const src = sample(from, 25);
    const direct = adopt(from, to, src);
    const stored = JSON.parse(JSON.stringify(snapshot(from, src)));
    const later = restore(to, stored);
    expect(later.reason).toBe(direct.reason);
    expect(later.dropped).toEqual(direct.dropped);
    if (from.constructor === to.constructor) return;
    // gen 1 and 2 have no gender or abilities, so both sides roll those at random
    const loose = (m: Mon) => ({ ...traits(to, m), gender: stored.gender === "-" ? null : to.gender(m), ability: stored.abilityLabel ? to.abilityValue(m) : null });
    expect(loose(later.mon!)).toEqual(loose(direct.mon!));
  });

  it("refuses an unreadable Pokémon", async () => {
    const s = await open("e");
    const m = s.blank();
    m.bad = true;
    expect(snapshot(s, m)).toBeNull();
  });
});
