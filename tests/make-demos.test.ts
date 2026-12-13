import { mkdirSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { openSave, PARTY } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

async function populate(blank: Uint8Array) {
  const save = await openSave(blank, "demo.sav");
  const known = save.data.species.flatMap((s, i) => (s ? [i] : []));
  const pick = (n: number) => known[n % known.length];
  const add = (box: number, index: number, species: number, level: number) => {
    const m = save.blank();
    save.setSpecies(m, species);
    save.setLevel(m, level);
    save.fixup(m);
    save.set({ box, index }, m);
    return m;
  };
  const home = Math.min(save.currentBox, save.boxes.length - 1);
  [5, 24, 93, 130, 142, 148].forEach((n, i) => add(PARTY, i, pick(n), 30 + i * 9));
  for (let i = 0; i < 17; i++) add(home, i, pick(i * 53), 5 + ((i * 7) % 90));
  for (let i = 0; i < 5; i++) add((home + 1) % save.boxes.length, i, known[known.length - 1 - i], 50);
  const formed = known.find((n) => (save.data.species[n]?.f?.length ?? 0) > 1);
  if (formed) {
    const m = add(home, 20, formed, 40);
    m.form = 1;
    save.fixup(m);
  }
  if (save.gen >= 2) save.setShiny(save.boxes[home].slots[2]!, true);
  const pocket = save.pockets.find((p) => !p.fixed && p.items.length > 3);
  if (pocket) pocket.slots[0] = { item: pocket.items[3], qty: 5 };
  save.trainer.money = 123456;
  save.trainer.coins = Math.min(500, save.maxCoins);
  const out = save.export();
  const again = await openSave(out, "demo.sav");
  if (!again.checksOk) throw new Error("demo save failed its own checksums");
  return out;
}

it.runIf(process.env.MAKE_DEMOS)("writes demo saves", async () => {
  mkdirSync("tests/.demo", { recursive: true });
  for (const [kind, build] of Object.entries(BUILDERS)) {
    writeFileSync(`tests/.demo/${kind}.sav`, await populate(build()));
  }
});
