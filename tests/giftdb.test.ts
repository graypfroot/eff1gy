import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { check, loadLearnsets } from "../src/lib/check";
import { buildGift, eventPlace, gifts, workingGifts } from "../src/lib/giftdb";
import { livingDex } from "../src/lib/livingdex";
import { BUILDERS } from "./all-fixtures";

const open = (kind: string) => openSave(BUILDERS[kind](), "x.sav");

describe("mystery gift database", () => {
  it.each([["e", 290], ["hgss", 130], ["oras", 220], ["usum", 230], ["swsh", 150], ["sv", 130]] as const)("%s has working events", async (kind, least) => {
    const s = await open(kind);
    const learn = await loadLearnsets(s);
    const list = workingGifts(s, () => s.blank(), learn);
    expect(list.length).toBeGreaterThan(least);
    for (const { mon } of list.slice(0, 40)) {
      expect(mon.fateful).toBe(true);
      expect(mon.metLocation).toBe(eventPlace(s));
      expect(check(s, mon, learn)).toEqual([]);
    }
  });

  it("builds zarude's sword and shield event with its moves", async () => {
    const s = await open("swsh");
    const learn = await loadLearnsets(s);
    const ev = gifts(s).find((g) => g.sp === 893 && !g.fn && g.lv === 60)!;
    const r = buildGift(s, ev, () => s.blank(), learn)!;
    expect(r.ok).toBe(true);
    expect(r.mon.moves.map((m) => s.data.moves[m]?.n)).toEqual(["Close Combat", "Power Whip", "Swagger", "Snarl"]);
    expect(r.mon.level).toBe(60);
  });

  it("lets the living dex use events for mythicals", async () => {
    const s = await open("hgss");
    const learn = await loadLearnsets(s);
    const dex = livingDex(s, () => s.blank(), learn, { forms: false, shiny: false, missingOnly: true, keepIllegal: false, level: 50 });
    expect(dex.mons.some((m) => m.species === 251 && m.fateful)).toBe(true);
    expect(dex.illegal).toBe(0);
  }, 120000);

  it("stays off where the game has no event location", async () => {
    expect(gifts(await open("bdsp"))).toEqual([]);
  });
});
