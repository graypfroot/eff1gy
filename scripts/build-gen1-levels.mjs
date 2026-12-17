// the lowest level every gen 1 pokemon can be at, out of pokeapi's encounter lists. gen 1 never writes down where anything was met, so this is all there is to go on
import { readFileSync, writeFileSync } from "node:fs";

const cache = new URL("./.cache/", import.meta.url);
const csv = (name) => {
  const [head, ...rows] = readFileSync(new URL(`${name}.csv`, cache), "utf8").trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [keys[i], v])));
};
const GAMES = new Set(["red", "blue", "yellow", "red-japan", "green-japan", "blue-japan"]);
const games = new Set(csv("versions").filter((v) => GAMES.has(v.identifier)).map((v) => v.id));
const species = new Map(csv("pokemon").map((p) => [p.id, +p.species_id]));
const method = new Map(csv("encounter_methods").map((m) => [m.id, m.identifier]));
const how = new Map(csv("encounter_slots").map((s) => [s.id, method.get(s.encounter_method_id)]));
const wild = {}, traded = new Set([75, 76, 93, 94]);
for (const e of csv("encounters")) {
  if (!games.has(e.version_id)) continue;
  const sp = species.get(e.pokemon_id);
  // someone in the game trades you these at whatever level yours was (and those four in japan's blue)
  if (how.get(e.encounter_slot_id) === "npc-trade") traded.add(sp);
  else wild[sp] = Math.min(wild[sp] ?? 100, +e.min_level);
}
const from = new Map(csv("pokemon_species").map((s) => [+s.id, +s.evolves_from_species_id || 0]));
const at = new Map();
for (const e of csv("pokemon_evolution")) if (e.evolution_trigger_id === "1" && e.minimum_level) at.set(+e.evolved_species_id, +e.minimum_level);
const low = (sp) => {
  if (traded.has(sp)) return 0;
  const p = from.get(sp), before = p && p <= 151 ? low(p) : 101;
  return before ? Math.min(wild[sp] ?? 101, Math.max(before, at.get(sp) ?? 0)) : 0;
};
// mew was only ever an event, so there's no level to go by
const out = [0, ...Array.from({ length: 151 }, (_, i) => (i === 150 ? 0 : low(i + 1)))];
writeFileSync(new URL("../src/data/gen1-levels.json", import.meta.url), JSON.stringify(out));
console.log(out.join(" "));
