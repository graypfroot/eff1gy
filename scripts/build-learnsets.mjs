import { Dex } from "@pkmn/dex";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "src", "data", "learn");
const cacheDir = join(here, ".cache");
await mkdir(out, { recursive: true });
await mkdir(cacheDir, { recursive: true });

async function csv(name) {
  const file = join(cacheDir, `${name}.csv`);
  if (!existsSync(file)) {
    const res = await fetch(`https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/${name}.csv`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    await writeFile(file, await res.text());
  }
  const [head, ...rows] = (await readFile(file, "utf8")).trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((r) => Object.fromEntries(r.split(",").map((v, i) => [keys[i], v])));
}

const groupGen = new Map((await csv("version_groups")).filter((g) => !g.identifier.startsWith("lets-go")).map((g) => [g.id, +g.generation_id]));
const speciesOf = new Map((await csv("pokemon")).map((p) => [p.id, +p.species_id]));
const api = new Map();
const how = new Map();
const mark = (key, move, gen, egg) => {
  const moves = how.get(key) ?? new Map();
  const per = moves.get(move) ?? { egg: new Set(), other: new Set() };
  per[egg ? "egg" : "other"].add(gen);
  moves.set(move, per);
  how.set(key, moves);
};
for (const r of await csv("pokemon_moves")) {
  const gen = groupGen.get(r.version_group_id);
  if (!gen || gen < 3 || gen > 7) continue;
  const num = speciesOf.get(r.pokemon_id);
  if (!num) continue;
  mark(`n${num}`, +r.move_id, gen, r.pokemon_move_method_id === "2" || r.pokemon_move_method_id === "6");
  const level = r.pokemon_move_method_id === "1" && +r.level > 1 ? +r.level : 1;
  const moves = api.get(num) ?? new Map();
  const per = moves.get(+r.move_id) ?? new Map();
  per.set(gen, Math.min(per.get(gen) ?? 255, level));
  moves.set(+r.move_id, per);
  api.set(num, moves);
}

const all = Dex.species.all().filter((s) => s.num >= 1);

async function collect(dex, gens) {
  const out = new Map();
  for (const s of all) {
    const data = await dex.learnsets.get(s.id);
    const moves = new Map();
    for (const [id, how] of Object.entries(data.learnset ?? {})) {
      const num = Dex.moves.get(id).num;
      if (num < 1) continue;
      for (const h of how) {
        const m = /^(\d)([A-Z])(\d*)$/.exec(h);
        if (!m || m[2] === "V") continue;
        const gen = +m[1];
        if (!gens.includes(gen)) continue;
        if (gen >= 3 && gen <= 7) mark(s.id, num, gen, m[2] === "E");
        const level = m[2] === "L" && gen >= 3 && gen <= 7 && +m[3] > 1 ? +m[3] : 1;
        const per = moves.get(num) ?? new Map();
        const was = per.get(gen);
        per.set(gen, was === undefined ? level : Math.min(was, level));
        moves.set(num, per);
      }
    }
    out.set(s.id, moves);
  }
  return out;
}

const classic = await collect(Dex.forGen(2), [1, 2]);
const modern = await collect(Dex, [3, 4, 5, 6, 7, 8, 9]);

function family(num) {
  const ids = new Set();
  for (const s of all.filter((x) => x.num === num)) {
    for (let cur = s; cur?.exists; cur = cur.prevo ? Dex.species.get(cur.prevo) : null) ids.add(cur.id);
  }
  return [...ids];
}

const maxSpecies = Math.max(...all.map((s) => s.num));
const maxMove = Math.max(...Dex.moves.all().filter((m) => m.num > 0).map((m) => m.num));
const sets = {};
for (let num = 1; num <= maxSpecies; num++) {
  const merged = new Map();
  const add = (move, per) => {
    if (move < 1 || move > maxMove) return;
    const into = merged.get(move) ?? new Map();
    for (const [gen, level] of per) into.set(gen, Math.min(into.get(gen) ?? 255, level));
    merged.set(move, into);
  };
  const ids = family(num);
  for (const id of ids) for (const src of [classic, modern]) for (const [move, per] of src.get(id) ?? []) add(move, per);
  for (const n of new Set(ids.map((id) => Dex.species.get(id).num))) for (const [move, per] of api.get(n) ?? []) add(move, per);
  const bytes = [];
  for (const [move, per] of [...merged].sort((a, b) => a[0] - b[0])) {
    let mask = 0;
    for (const gen of per.keys()) mask |= 1 << (gen - 1);
    bytes.push(move & 0xff, move >> 8, mask & 0xff, mask >> 8);
    for (let gen = 1; gen <= 9; gen++) if (per.has(gen)) bytes.push(per.get(gen));
  }
  sets[num] = Buffer.from(bytes).toString("base64");
}

const egg = {};
for (let num = 1; num <= maxSpecies; num++) {
  const ids = family(num);
  const keys = [...ids, ...new Set(ids.map((id) => `n${Dex.species.get(id).num}`))];
  const merged = new Map();
  for (const key of keys) {
    for (const [move, per] of how.get(key) ?? []) {
      const into = merged.get(move) ?? { egg: new Set(), other: new Set() };
      for (const g of per.egg) into.egg.add(g);
      for (const g of per.other) into.other.add(g);
      merged.set(move, into);
    }
  }
  const bytes = [];
  for (const [move, per] of [...merged].sort((a, b) => a[0] - b[0])) {
    let mask = 0;
    for (const g of per.egg) if (!per.other.has(g)) mask |= 1 << (g - 1);
    if (mask && move <= maxMove) bytes.push(move & 0xff, move >> 8, mask);
  }
  if (bytes.length) egg[num] = Buffer.from(bytes).toString("base64");
}

for (let gen = 1; gen <= 9; gen++) await rm(join(out, `gen${gen}.json`), { force: true });
await writeFile(join(out, "all.json"), JSON.stringify({ maxMove, sets, egg }));
console.log(`${maxSpecies} species, moves to ${maxMove}`);

const SIDE = { pb7: ["19"], pb8: ["23"], pa8: ["24"], pa9: ["30", "31"] };
const sideRaw = new Map(Object.keys(SIDE).map((k) => [k, new Map()]));
for (const r of await csv("pokemon_moves")) {
  const key = Object.keys(SIDE).find((k) => SIDE[k].includes(r.version_group_id));
  const num = key && speciesOf.get(r.pokemon_id);
  if (!num) continue;
  const moves = sideRaw.get(key).get(num) ?? new Set();
  moves.add(+r.move_id);
  sideRaw.get(key).set(num, moves);
}
const side = {};
for (const [key, raw] of sideRaw) {
  side[key] = {};
  for (let num = 1; num <= maxSpecies; num++) {
    const nums = new Set(family(num).map((id) => Dex.species.get(id).num));
    const moves = new Set([...nums].flatMap((n) => [...(raw.get(n) ?? [])]));
    if (!moves.size) continue;
    const bytes = [...moves].filter((m) => m <= maxMove).sort((a, b) => a - b).flatMap((m) => [m & 0xff, m >> 8]);
    side[key][num] = Buffer.from(bytes).toString("base64");
  }
}
await writeFile(join(out, "side.json"), JSON.stringify(side));
console.log(`side games: ${Object.entries(side).map(([k, v]) => `${k} ${Object.keys(v).length} species`).join(", ")}`);
