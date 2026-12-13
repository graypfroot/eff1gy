import { Dex } from "@pkmn/dex";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { baseSpecies, buildAbilities, buildMoves, loadTables, outDir } from "./lib-lgpe-bdsp.mjs";

const MAX_SPECIES = 809;
const MAX_MOVE = 742;
const MAX_ITEM = 1057;
const MAX_ABILITY = 233;

const dex = Dex.forGen(7);
const { exp, items, entry } = await loadTables();
const byNum = baseSpecies(dex);

const inGame = (n) => n <= 151 || n === 808 || n === 809;
const species = [null];
let forms = 0;
for (let n = 1; n <= MAX_SPECIES; n++) {
  const s = byNum.get(n);
  if (!inGame(n) || !s) { species.push(null); continue; }
  const e = entry(dex, s, true);
  const alt = [];
  const alola = dex.species.get(`${s.name}-Alola`);
  if (alola.exists && n !== 25) alt.push([1, alola, "Alola"]);
  if (n === 25) alt.push([8, dex.species.get("Pikachu-Starter"), "Partner"]);
  if (n === 133) alt.push([1, dex.species.get("Eevee-Starter"), "Partner"]);
  if (alt.length) {
    const [index, form, label] = alt[0];
    if (!form.exists) throw new Error(`missing form of ${s.name}`);
    e.f = [];
    e.fn = [];
    for (let i = 0; i <= index; i++) {
      e.f.push(i === index ? entry(dex, form, true) : { ...entry(dex, s, true) });
      e.fn.push(i === index ? label : i === 0 ? "Normal" : "");
    }
    forms++;
  }
  species.push(e);
}

const { moves, missing } = buildMoves(dex, MAX_MOVE, { absorb: 15, megadrain: 10 });

const locations = { 50: "GO Park", 30001: "Link Trade (NPC)", 30002: "Link Trade" };

const out = { species, exp, moves, items: items(7, MAX_ITEM), locations, abilities: buildAbilities(dex, MAX_ABILITY) };
await writeFile(join(outDir, "lgpe.json"), JSON.stringify(out));
console.log(`lgpe: species ${species.filter(Boolean).length}, with forms ${forms}, moves ${moves.length - 1} (${missing} unnamed), ` +
  `items ${Object.keys(out.items).length}, abilities ${out.abilities.filter(Boolean).length - 1}`);
