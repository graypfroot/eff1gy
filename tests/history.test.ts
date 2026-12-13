import { describe, expect, it } from "vitest";
import { openSave, PARTY } from "../src/lib";
import { History } from "../src/lib/history";
import { BUILDERS } from "./all-fixtures";

async function populated(kind: string) {
  const s = await openSave(BUILDERS[kind](), "a.sav");
  const known = s.data.species.flatMap((sp, i) => (sp ? [i] : []));
  for (let i = 0; i < 3; i++) {
    const m = s.blank();
    s.setSpecies(m, known[(i * 7 + 3) % known.length]);
    s.fixup(m);
    s.set({ box: PARTY, index: i }, m);
  }
  for (let i = 0; i < 6; i++) {
    const m = s.blank();
    s.setSpecies(m, known[(i * 11 + 1) % known.length]);
    s.fixup(m);
    s.set({ box: 0, index: i }, m);
  }
  const file = s.export();
  return { file, save: await openSave(file, "a.sav") };
}

const summary = (s: Awaited<ReturnType<typeof openSave>>) => JSON.stringify({
  party: s.party.map((m) => [m.species, m.level, m.nickname]),
  boxes: s.boxes.slice(0, 3).map((b) => [b.name, b.slots.map((m) => (m ? [m.species, m.level, m.nickname] : 0))]),
  trainer: s.trainer,
  pockets: s.pockets.map((p) => p.slots.filter((x) => x.item && x.qty)),
});

describe.each(["r", "c", "e", "hgss", "b2w2", "oras", "usum", "lgpe", "bdsp", "swsh", "sv", "pla", "za"])("undo (%s)", (kind) => {
  it("steps back and forward through edits, and undoing everything restores the file exactly", async () => {
    const { file, save } = await populated(kind);
    const h = new History(save);
    const states = [summary(save)];
    let clock = 10_000;
    const step = (fn: () => void) => {
      fn();
      h.record((clock += 5000));
      states.push(summary(save));
    };

    step(() => {
      const m = save.party[0];
      save.setLevel(m, 77);
      m.nickname = save.cleanText("Undo", save.nickLen);
      m.dirty = true;
      save.fixup(m);
    });
    step(() => save.move({ box: 0, index: 0 }, { box: 1, index: 0 }));
    step(() => save.move({ box: 0, index: 1 }, { box: PARTY, index: 1 }));
    step(() => save.set({ box: 0, index: save.boxes[0].slots.findIndex(Boolean) }, null));
    step(() => {
      save.trainer.money = 4321;
      const pocket = save.pockets.find((p) => !p.fixed && p.items.length);
      if (pocket) pocket.slots[0] = { item: pocket.items[0], qty: 1 };
    });
    step(() => save.clearBox(0));

    for (let i = states.length - 2; i >= 0; i--) {
      expect(h.undo()).toBe(true);
      expect(summary(save)).toBe(states[i]);
    }
    expect(h.canUndo).toBe(false);
    expect(save.export()).toEqual(file);

    for (let i = 1; i < states.length; i++) {
      expect(h.redo()).toBe(true);
      expect(summary(save)).toBe(states[i]);
    }
    expect(h.canRedo).toBe(false);
    const again = await openSave(save.export(), "a.sav");
    expect(again.checksOk).toBe(true);
    expect(summary(again)).toBe(states[states.length - 1]);
  });

  it("treats a burst of edits as one step", async () => {
    const { save } = await populated(kind);
    const h = new History(save);
    const before = save.party[0].level;
    for (let i = 0; i < 5; i++) {
      save.setLevel(save.party[0], 20 + i);
      h.record(1000 + i * 100);
    }
    h.undo();
    expect(save.party[0].level).toBe(before);
    expect(h.canUndo).toBe(false);
  });
});
