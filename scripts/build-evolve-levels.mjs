// the level each pokemon evolves at, out of pokeapi. only the ones where leveling up is the only way to get there
import { readFileSync, writeFileSync } from "node:fs";

const cache = new URL("./.cache/", import.meta.url);
const csv = (name) => {
  const [head, ...rows] = readFileSync(new URL(`${name}.csv`, cache), "utf8").trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [keys[i], v])));
};
const ways = new Map();
for (const e of csv("pokemon_evolution")) {
  // friendship and the like still takes a level up, so those count as 1
  const level = e.evolution_trigger_id === "1" ? +e.minimum_level || 1 : 0;
  (ways.get(+e.evolved_species_id) ?? ways.set(+e.evolved_species_id, []).get(+e.evolved_species_id)).push(level);
}
const out = {};
for (const [sp, levels] of [...ways].sort((a, b) => a[0] - b[0])) if (levels.every(Boolean)) out[sp] = Math.min(...levels);
// bisharp has to beat the others first, and it's 52 before it even is one
out[983] = 53;
writeFileSync(new URL("../src/data/evolve-levels.json", import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, "species", [149, 248, 635, 637, 625, 628, 630, 887, 706].map((s) => `${s}:${out[s]}`).join(" "));
