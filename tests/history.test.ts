import { describe, expect, it } from "vitest";
import { openSave, PARTY } from "../src/lib";
import { History } from "../src/lib/history";
import { canLive } from "../src/lib/liveram";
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

describe.each(Object.keys(BUILDERS))("undo after an export in between (%s)", (kind) => {
  it("saves what undo shows, even when the blocks view or a cancelled save exported first", async () => {
    const { file, save } = await populated(kind);
    const h = new History(save);
    const boxed = save.boxes[0].slots.find(Boolean)!;
    const level = boxed.level;
    save.setLevel(boxed, level === 55 ? 56 : 55);
    save.setLevel(save.party[0], save.party[0].level === 44 ? 45 : 44);
    save.trainer.money = 4321;
    const pocket = save.pockets.find((p) => !p.fixed && p.items.length);
    if (pocket) pocket.slots[0] = { item: pocket.items[0], qty: 3 };
    h.record(10_000);
    const edited = summary(save);

    save.export();
    if (canLive(save)) save.liveBoxes();
    expect(h.undo()).toBe(true);
    expect(boxed.level).toBe(level);
    const back = await openSave(save.export(), "a.sav");
    expect(summary(back)).toBe(summary(save));
    expect(back.boxes[0].slots.find(Boolean)!.level).toBe(level);
    expect(save.export()).toEqual(file);

    save.export();
    expect(h.redo()).toBe(true);
    const again = await openSave(save.export(), "a.sav");
    expect(summary(again)).toBe(edited);
  });
});

describe.each(["e", "rs", "frlg", "swsh", "sv", "pla", "za"])("live boxes and undo (%s)", (kind) => {
  it("undo puts the old bytes back in what goes to the game", async () => {
    const { save } = await populated(kind);
    if (!canLive(save)) throw new Error("no live boxes");
    const h = new History(save);
    const before = save.liveBoxes();
    const m = save.boxes[0].slots.find(Boolean)!;
    save.setLevel(m, m.level === 60 ? 61 : 60);
    h.record(10_000);
    const after = save.liveBoxes();
    expect(after).not.toEqual(before);
    h.undo();
    expect(save.liveBoxes()).toEqual(before);
    h.redo();
    expect(save.liveBoxes()).toEqual(after);
  });
});

describe.each(["r", "rj", "g", "c", "rs", "e", "frlg"])("undo event edits (%s)", (kind) => {
  it("takes back badges, flags, variables, clocks and the roamer along with trainer edits", async () => {
    const { file, save } = await populated(kind);
    const h = new History(save);
    const ev = (await save.events())!;
    const badge = ev.flags.find((f) => /^BADGE/.test(f.name))!;
    const story = ev.flags.find((f) => !/^BADGE/.test(f.name))!;
    const steps: (() => void)[] = [
      () => ev.setFlag(badge.id, !ev.flag(badge.id)),
      () => {
        ev.setFlag(story.id, !ev.flag(story.id));
        save.trainer.money = 1234;
      },
      () => save.setLevel(save.party[0], 33),
    ];
    if (ev.vars.length) steps.push(() => ev.setVar(ev.vars[0].id, 77));
    if (ev.clocks?.length) steps.push(() => ev.clocks![0].set({ days: 3, hours: 4, minutes: 5, seconds: 6 }));
    if (ev.roamer) steps.push(() => ev.roamer!.set({ ...ev.roamer!.get(), level: 42, active: true }));

    const read = (e: typeof ev) => JSON.stringify({
      badge: e.flag(badge.id), story: e.flag(story.id),
      vars: e.vars.slice(0, 1).map((v) => e.getVar(v.id)),
      clocks: e.clocks?.map((c) => c.get()), roamer: e.roamer?.get(),
    });
    const files = [file];
    const shown = [read(ev)];
    let clock = 10_000;
    for (const step of steps) {
      step();
      h.record((clock += 5000));
      files.push(save.export());
      shown.push(read(ev));
    }

    for (let i = files.length - 2; i >= 0; i--) {
      expect(h.undo()).toBe(true);
      expect(read(ev)).toBe(shown[i]);
      expect(save.export()).toEqual(files[i]);
    }
    const back = await openSave(save.export(), "a.sav");
    expect(read((await back.events())!)).toBe(shown[0]);

    for (let i = 1; i < files.length; i++) {
      expect(h.redo()).toBe(true);
      expect(read(ev)).toBe(shown[i]);
      expect(save.export()).toEqual(files[i]);
    }
    const again = await openSave(save.export(), "a.sav");
    expect(read((await again.events())!)).toBe(shown[shown.length - 1]);
    expect(summary(again)).toBe(summary(save));
  });
});

describe.each(["r", "c", "e", "frlg"])("undo keeps event bytes cheaply (%s)", (kind) => {
  it("only copies them again when they actually change", async () => {
    const save = await openSave(BUILDERS[kind](), "a.sav");
    const ev = (await save.events())!;
    const first = save.sideState();
    save.trainer.money = 99;
    expect(save.sideState(first)).toBe(first);
    ev.setFlag(ev.flags[0].id, !ev.flag(ev.flags[0].id));
    const next = save.sideState(first);
    expect(next).not.toBe(first);
    expect(save.sideState(next)).toBe(next);
  });
});
