import { describe, expect, it } from "vitest";
import { openSave, PARTY } from "../src/lib";
import { makePluginApi, type PluginContext } from "../src/pluginApi";
import { BUILDERS } from "./all-fixtures";

async function setup(kind = "sv") {
  const save = await openSave(BUILDERS[kind](), "main");
  let changes = 0;
  const toasts: string[] = [];
  const ctx: PluginContext = { save, learn: null, sel: null, box: 0, fresh: () => save.blank(), changed: () => changes++, toast: (t) => toasts.push(t) };
  return { save, api: makePluginApi(() => ctx), changes: () => changes, toasts };
}

describe("plugin api", () => {
  it("adds, edits and removes pokemon through the editor's own rules", async () => {
    const { save, api, changes } = await setup();
    const at = api["save.add"]({ species: "Garchomp", level: 50 }) as { box: number; index: number };
    expect(save.get(at)?.species).toBe(445);
    const m = api["save.set"](at, { ivs: [99, 31, 31, 31, 31, -5], nature: "Jolly", shiny: true, moves: ["Earthquake", 9999] }) as { ivs: number[]; shiny: boolean; moves: number[] };
    expect(m.ivs).toEqual([31, 31, 31, 31, 31, 0]);
    expect(m.shiny).toBe(true);
    expect(save.data.moves[m.moves[0]]?.n).toBe("Earthquake");
    expect(api["save.remove"](at)).toBe(true);
    expect(save.get(at)).toBeNull();
    expect(changes()).toBe(3);
  });

  it("refuses bad locations and unknown calls", async () => {
    const { api, save } = await setup();
    expect(() => api["save.get"]({ box: 999, index: 0 })).toThrow(/bad location/);
    expect(() => api["save.get"]("box 1")).toThrow(/bad location/);
    expect(() => api["save.set"]({ box: 0, index: 0 }, null)).toThrow();
    expect(api["file.read"]).toBeUndefined();
    expect(Object.keys(api).every((k) => /^(save|legality|showdown|data|ui)\./.test(k))).toBe(true);
    expect(api["save.get"]({ box: PARTY, index: 5 })).toBe(save.party[5] ? expect.anything() : null);
  });

  it("says where a let's go addition really went, and fails when it didn't fit", async () => {
    const save = await openSave(BUILDERS.lgpe(), "savedata.bin");
    let changes = 0;
    const ctx: PluginContext = { save, learn: null, sel: null, box: 3, fresh: () => save.blank(), changed: () => changes++, toast: () => {} };
    const api = makePluginApi(() => ctx);
    const first = api["save.add"]({ species: "Pikachu" });
    const second = api["save.add"]({ species: "Eevee" });
    expect(first).toEqual({ box: 0, index: 0 });
    expect(second).toEqual({ box: 0, index: 1 });
    expect(save.get(second as { box: number; index: number })?.species).toBe(133);

    save.party = [save.blank()];
    let left = 1000 - [...save.all()].length;
    for (const b of save.boxes) for (let i = 0; i < b.slots.length && left > 0; i++) if (!b.slots[i]) {
      const m = save.blank();
      m.dirty = true;
      b.slots[i] = m;
      left--;
    }
    expect(save.boxes.some((b) => b.slots.includes(null))).toBe(true);
    const before = changes;
    expect(() => api["save.add"]({ species: "Mew" })).toThrow(/no room/);
    expect(api["showdown.import"]("Mew\n- Pound")).toBe(0);
    expect(changes).toBe(before);
  });

  it("imports showdown sets and checks legality", async () => {
    const { api, save } = await setup();
    expect(api["showdown.import"]("Pikachu @ Light Ball\n- Thunderbolt\n\nEevee\n- Tackle")).toBe(2);
    const added = [...save.all()].filter(([m]) => m.species === 25 || m.species === 133);
    expect(added.length).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(api["legality.check"](added[0][1]))).toBe(true);
  });
});

