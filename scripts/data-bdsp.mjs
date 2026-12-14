import { Dex } from "@pkmn/dex";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { baseSpecies, buildAbilities, buildMoves, loadTables, outDir } from "./lib-lgpe-bdsp.mjs";

const MAX_SPECIES = 493;
const MAX_MOVE = 826;
const MAX_ITEM = 1822;
const MAX_ABILITY = 267;

const dex = Dex.forGen(8);
const { exp, items, entry } = await loadTables();
const byNum = baseSpecies(dex);

const FORMS = new Set([201, 386, 412, 413, 422, 423, 479, 487, 492, 493]);

const species = [null];
let forms = 0;
for (let n = 1; n <= MAX_SPECIES; n++) {
  const s = byNum.get(n);
  if (!s) throw new Error(`missing species ${n}`);
  const e = entry(dex, s, false);
  if (FORMS.has(n)) {
    const order = s.formeOrder;
    if (!order || order[0] !== s.name) throw new Error(`${s.name}: unexpected form list`);
    e.f = [];
    e.fn = [];
    for (const name of order) {
      const form = dex.species.get(name);
      if (!form.exists) throw new Error(`missing form ${name}`);
      e.f.push(entry(dex, name === s.name ? s : form, false));
      e.fn.push((name === s.name ? s.baseForme : form.forme) || "Normal");
    }
    forms++;
  }
  species.push(e);
}

const { moves, missing } = buildMoves(dex, MAX_MOVE);

const placeNames = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "data", "bdsp-locations.txt"), "utf8").split(/\r?\n/).filter(Boolean);
const locations = { ...Object.fromEntries(placeNames.map((n, i) => [i, n])), 30001: "Link Trade (NPC)", 60010: "Nursery Couple", 65535: "(None)" };

const itemNames = items(8, MAX_ITEM);
for (let i = 0; i < 100; i++) itemNames[328 + i] = `TM${String(i + 1).padStart(2, "0")}`;
["Mysterious Shard S", "Mysterious Shard L", "Digger Drill", "Kanto Slate", "Johto Slate", "Soul Slate", "Rainbow Slate",
  "Squall Slate", "Oceanic Slate", "Tectonic Slate", "Stratospheric Slate", "Genome Slate", "Discovery Slate",
  "Distortion Slate", "DS Sounds"].forEach((name, i) => { itemNames[1808 + i] = name; });

const out = { species, exp, moves, items: itemNames, locations, abilities: buildAbilities(dex, MAX_ABILITY) };
await writeFile(join(outDir, "bdsp.json"), JSON.stringify(out));
console.log(`bdsp: species ${species.length - 1}, with forms ${forms}, moves ${moves.length - 1} (${missing} unnamed), ` +
  `items ${Object.keys(out.items).length}, abilities ${out.abilities.filter(Boolean).length - 1}`);
