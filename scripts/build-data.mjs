import { Dex } from "@pkmn/dex";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(here, ".cache");
const outDir = join(here, "..", "src", "data");
const BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv";

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows;
  return body.filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

async function csv(name) {
  await mkdir(cacheDir, { recursive: true });
  const file = join(cacheDir, `${name}.csv`);
  if (!existsSync(file)) {
    const res = await fetch(`${BASE}/${name}.csv`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    await writeFile(file, await res.text());
  }
  return parseCsv(await readFile(file, "utf8"));
}

const EN = "9";
const GENS = [
  { gen: 1, maxSpecies: 151, maxMove: 165, version: "red" },
  { gen: 2, maxSpecies: 251, maxMove: 251, version: null },
  { gen: 3, maxSpecies: 386, maxMove: 354, version: "emerald" },
];

const [speciesCsv, expCsv, itemIdx, itemNames, locIdx, locNames, pkIdx, versions] = await Promise.all(
  ["pokemon_species", "experience", "item_game_indices", "item_names", "location_game_indices",
    "location_names", "pokemon_game_indices", "versions"].map(csv));

const exp = Array.from({ length: 6 }, () => new Array(101).fill(0));
for (const r of expCsv) exp[+r.growth_rate_id - 1][+r.level] = +r.experience;

const genderThreshold = { "-1": 255, 0: 0, 1: 31, 2: 63, 3: 95, 4: 127, 5: 159, 6: 191, 7: 223, 8: 254 };
const itemName = new Map(itemNames.filter((r) => r.local_language_id === EN).map((r) => [r.item_id, r.name]));
const locName = new Map(locNames.filter((r) => r.local_language_id === EN).map((r) => [r.location_id, r.name]));

for (const { gen, maxSpecies, maxMove, version } of GENS) {
  const dex = Dex.forGen(gen);

  const byNum = new Map();
  for (const s of dex.species.all()) {
    if (s.num >= 1 && s.num <= maxSpecies && s.name === s.baseSpecies) byNum.set(s.num, s);
  }
  const species = [null];
  for (let n = 1; n <= maxSpecies; n++) {
    const s = byNum.get(n);
    const row = speciesCsv.find((r) => +r.id === n);
    if (!s || !row) throw new Error(`gen ${gen}: missing species ${n}`);
    const b = s.baseStats;
    const entry = {
      n: s.name.normalize("NFC"),
      t: s.types,
      s: [b.hp, b.atk, b.def, b.spe, b.spa, b.spd],
      g: genderThreshold[row.gender_rate],
      x: +row.growth_rate_id - 1,
      c: +row.capture_rate,
    };
    if (gen >= 3) entry.a = s.abilities[1] ? [s.abilities[0], s.abilities[1]] : [s.abilities[0]];
    species.push(entry);
  }

  const moveByNum = new Map();
  for (const m of dex.moves.all()) if (m.num >= 1 && m.num <= maxMove && !moveByNum.has(m.num)) moveByNum.set(m.num, m);
  const moves = [null];
  for (let n = 1; n <= maxMove; n++) {
    const m = moveByNum.get(n);
    if (!m) throw new Error(`gen ${gen}: missing move ${n}`);
    moves.push({ n: m.name, t: m.type, pp: m.pp });
  }

  const items = {};
  for (const r of itemIdx) if (+r.generation_id === gen && itemName.has(r.item_id)) items[+r.game_index] = itemName.get(r.item_id);

  const locations = {};
  for (const r of locIdx) if (+r.generation_id === gen && locName.has(r.location_id)) locations[+r.game_index] = locName.get(r.location_id);

  const internal = {};
  if (version) {
    const vid = versions.find((v) => v.identifier === version).id;
    for (const r of pkIdx) if (r.version_id === vid && +r.pokemon_id <= maxSpecies) internal[+r.game_index] = +r.pokemon_id;
    if (Object.keys(internal).length !== maxSpecies) throw new Error(`gen ${gen}: internal index table incomplete`);
  }

  await writeFile(join(outDir, `gen${gen}.json`), JSON.stringify({ species, exp, moves, items, locations, internal }));
  console.log(`gen ${gen}: species ${species.length - 1}, moves ${moves.length - 1}, items ${Object.keys(items).length}, ` +
    `locations ${Object.keys(locations).length}, internal ${Object.keys(internal).length}`);
}
