import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

describe("gen 3 events", () => {
  it.each(["rs", "e", "frlg"])("%s: flags, vars, roamer and clock survive a save", async (kind) => {
    const s = await openSave(BUILDERS[kind](), "x.sav");
    const ev = (await s.events())!;
    const badge = ev.flags.find((f) => f.name === "BADGE03_GET")!;
    expect(badge).toBeTruthy();
    ev.setFlag(badge.id, true);
    const v = ev.vars.at(-1)!;
    ev.setVar(v.id, 1234);
    ev.roamer!.set({ ...ev.roamer!.get(), species: 381, level: 40, active: true, shiny: true });
    ev.clocks?.[0]?.set({ days: 12, hours: 5, minutes: 30, seconds: 0 });

    const back = await openSave(s.export(), "x.sav");
    expect(back.checksOk).toBe(true);
    const ev2 = (await back.events())!;
    expect(ev2.flag(badge.id)).toBe(true);
    expect(ev2.flag(badge.id + 1)).toBe(false);
    expect(ev2.getVar(v.id)).toBe(1234);
    expect(ev2.roamer!.get()).toMatchObject({ species: 381, level: 40, active: true, shiny: true });
    if (ev2.clocks?.length) expect(ev2.clocks[0].get()).toEqual({ days: 12, hours: 5, minutes: 30, seconds: 0 });
  });

  it("only gen 3 has events for now", async () => {
    expect((await openSave(BUILDERS.sv(), "main")).hasEvents()).toBe(false);
  });
});

describe("game boy events", () => {
  it.each([["r", "BEAT_BROCK", "BADGE_BOULDER"], ["rj", "BEAT_BROCK", "BADGE_BOULDER"], ["g", "BEAT_FALKNER", "BADGE_ZEPHYR"], ["c", "BEAT_FALKNER", "BADGE_RISING"]])(
    "%s: story flags and badges survive a save", async (kind, story, badge) => {
      const s = await openSave(BUILDERS[kind](), "x.sav");
      expect(s.hasEvents()).toBe(true);
      const ev = (await s.events())!;
      const a = ev.flags.find((f) => f.name === story)!;
      const b = ev.flags.find((f) => f.name === badge)!;
      ev.setFlag(a.id, true);
      ev.setFlag(b.id, true);
      const back = await openSave(s.export(), "x.sav");
      expect(back.checksOk).toBe(true);
      const ev2 = (await back.events())!;
      expect(ev2.flag(a.id)).toBe(true);
      expect(ev2.flag(b.id)).toBe(true);
      expect(ev2.flags.filter((f) => ev2.flag(f.id)).length).toBe(2);
    });

  it("leaves japanese gen 2 alone until it can be checked", async () => {
    expect((await openSave(BUILDERS.cj(), "x.sav")).hasEvents()).toBe(false);
  });
});
