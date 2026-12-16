// which move comes at which level, for every game, out of pokeapi. learn/all.json only knows the lowest level per generation
import { Dex } from "@pkmn/dex";
import { readFileSync, writeFileSync } from "node:fs";

const cache = new URL("./.cache/", import.meta.url);
const csv = (name) => {
  const [head, ...rows] = readFileSync(new URL(`${name}.csv`, cache), "utf8").trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [keys[i], v])));
};
// pokeapi's version groups and the game numbers saves use
const GROUPS = {
  1: ["rb"], 2: ["y"], 3: ["gs"], 4: ["c"], 5: [1, 2], 6: [3], 7: [4, 5], 8: [10, 11], 9: [12], 10: [7, 8], 11: [20, 21], 14: [22, 23], 15: [24, 25], 16: [26, 27],
  17: [30, 31], 18: [32, 33], 19: [42, 43], 20: [44, 45], 23: [48, 49], 24: [47], 25: [50, 51], 30: [52],
};
const formOf = new Map();
for (const p of csv("pokemon")) {
  const s = Dex.species.get(p.identifier);
  const base = Dex.species.get(s.exists ? s.baseSpecies : "");
  const i = s.exists ? (base.formeOrder ?? [base.name]).indexOf(s.name) : -1;
  if (p.is_default === "1") formOf.set(p.id, [+p.species_id, 0]);
  else if (i > 0) formOf.set(p.id, [+p.species_id, i]);
}
const got = new Map();
for (const r of csv("pokemon_moves")) {
  if (r.pokemon_move_method_id !== "1" || !GROUPS[r.version_group_id]) continue;
  const at = formOf.get(r.pokemon_id);
  if (!at) continue;
  const key = at[1] ? `${at[0]}-${at[1]}` : `${at[0]}`;
  const g = got.get(r.version_group_id) ?? got.set(r.version_group_id, new Map()).get(r.version_group_id);
  (g.get(key) ?? g.set(key, []).get(key)).push([+r.level, +(r.order || 0), +r.move_id]);
}
const pool = [], seen = new Map(), games = {};
for (const [id, names] of Object.entries(GROUPS)) {
  const table = {};
  for (const [key, list] of got.get(id) ?? []) {
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const bytes = Buffer.from(list.flatMap(([lv, , mv]) => [mv & 255, mv >> 8, lv])).toString("base64");
    if (!seen.has(bytes)) { seen.set(bytes, pool.length); pool.push(bytes); }
    table[key] = seen.get(bytes);
  }
  for (const [key, v] of Object.entries(table)) if (key.includes("-") && table[key.split("-")[0]] === v) delete table[key];
  for (const n of names) games[n] = names[0] === n ? table : names[0];
}
writeFileSync(new URL("../src/data/learn/levels.json", import.meta.url), JSON.stringify({ games, pool }));
console.log(pool.length, "lists,", JSON.stringify({ games, pool }).length, "bytes");
