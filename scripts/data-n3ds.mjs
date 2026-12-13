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
    if (!existsSync(file)) await writeFile(file, await res.text());
  }
  return parseCsv(await readFile(file, "utf8"));
}

const EN = "9";
const genderThreshold = { "-1": 255, 0: 0, 1: 31, 2: 63, 3: 95, 4: 127, 5: 159, 6: 191, 7: 223, 8: 254 };
const IN_GAME = new Set([null, "Unobtainable"]);

export async function build(o) {
  const { gen } = o;
  const [speciesCsv, expCsv, itemIdx, itemNames, locIdx, locNames] = await Promise.all(
    ["pokemon_species", "experience", "item_game_indices", "item_names", "location_game_indices", "location_names"].map(csv));
  const dex = Dex.forGen(gen);

  const exp = Array.from({ length: 6 }, () => new Array(101).fill(0));
  for (const r of expCsv) exp[+r.growth_rate_id - 1][+r.level] = +r.experience;

  const abilities = new Array(o.maxAbility + 1).fill("");
  for (const a of dex.abilities.all()) if (a.num >= 1 && a.num <= o.maxAbility && IN_GAME.has(a.isNonstandard)) abilities[a.num] = a.name;
  abilities[0] = "None";
  const abilityId = (name) => {
    const a = dex.abilities.get(name);
    if (!a.exists || a.num < 1 || a.num > o.maxAbility) throw new Error(`gen ${gen}: ability ${name}`);
    return a.num;
  };

  const exists = (s) => s.exists && IN_GAME.has(s.isNonstandard) && s.gen <= gen && s.num >= 1 && s.num <= o.maxSpecies;

  const byNum = new Map();
  for (const s of dex.species.all()) if (exists(s) && s.name === s.baseSpecies) byNum.set(s.num, s);

  const species = [null];
  for (let n = 1; n <= o.maxSpecies; n++) {
    const base = byNum.get(n);
    const row = speciesCsv.find((r) => +r.id === n);
    if (!base || !row) throw new Error(`gen ${gen}: missing species ${n}`);
    const g = genderThreshold[row.gender_rate];

    const entry = (stats, name, fixedGender = true) => {
      const b = stats.baseStats;
      const first = stats.abilities[0];
      const names = [first, stats.abilities[1] ?? first, stats.abilities.H ?? first];
      return {
        n: name,
        t: stats.types,
        s: [b.hp, b.atk, b.def, b.spe, b.spa, b.spd],
        g: !fixedGender ? g : stats.gender === "M" ? 0 : stats.gender === "F" ? 254 : stats.gender === "N" ? 255 : g,
        x: +row.growth_rate_id - 1,
        c: +row.capture_rate,
        a: names,
        ai: names.map(abilityId),
      };
    };
    const display = base.name === "Nidoran-F" ? "Nidoran♀" : base.name === "Nidoran-M" ? "Nidoran♂" : base.name;
    const top = entry(base, display, false);

    const order = base.formeOrder ?? [base.name];
    const valid = order.map((name) => exists(dex.species.get(name)));
    const last = valid.lastIndexOf(true);
    const make = (name, label) => {
      const f = dex.species.get(name);
      const usable = exists(f);
      const own = name === base.name;
      const shown = label ?? (own ? (base.baseForme ? `${display}-${base.baseForme}` : display) : name);
      return entry(usable ? f : base, shown);
    };
    let forms = order.slice(0, last + 1).map((name) => make(name));
    if (order.slice(0, last + 1).every((name, i) => !valid[i] || name === base.name)) forms = [];
    forms = o.fixForms?.(base.name, forms, make) ?? forms;
    if (forms.length > 1) {
      top.f = forms;
    }
    species.push(top);
  }

  const moveByNum = new Map();
  for (const m of dex.moves.all()) {
    if (m.num >= 1 && m.num <= o.maxMove && IN_GAME.has(m.isNonstandard) && !moveByNum.has(m.num)) moveByNum.set(m.num, m);
  }
  const moves = [null];
  for (let n = 1; n <= o.maxMove; n++) {
    const m = moveByNum.get(n) ?? (moveByNum.get(n - 1)?.isZ ? moveByNum.get(n - 1) : null);
    if (!m) throw new Error(`gen ${gen}: missing move ${n}`);
    moves.push({ n: m.name, t: m.type, pp: m.pp });
  }

  const itemName = new Map(itemNames.filter((r) => r.local_language_id === EN).map((r) => [r.item_id, r.name]));
  const items = {};
  for (const it of dex.items.all()) if (it.num >= 1 && it.num <= o.maxItem && IN_GAME.has(it.isNonstandard)) items[it.num] = it.name;
  for (const r of itemIdx) {
    const id = +r.game_index;
    if (+r.generation_id === gen && id >= 1 && id <= o.maxItem && itemName.has(r.item_id)) items[id] = itemName.get(r.item_id);
  }

  const locName = new Map(locNames.filter((r) => r.local_language_id === EN).map((r) => [r.location_id, r.name]));
  const locations = {};
  for (const r of locIdx) {
    const name = locName.get(r.location_id);
    if (+r.generation_id === gen && name && !locations[+r.game_index]) locations[+r.game_index] = name;
  }
  Object.assign(locations, o.locations);

  await writeFile(join(outDir, `gen${gen}.json`), JSON.stringify({ species, exp, moves, items, locations, abilities }));
  const forms = species.reduce((a, s) => a + (s?.f ? s.f.length - 1 : 0), 0);
  console.log(`gen ${gen}: species ${species.length - 1} (+${forms} forms), moves ${moves.length - 1}, ` +
    `items ${Object.keys(items).length}, locations ${Object.keys(locations).length}, abilities ${abilities.length - 1}`);
}

export const PATTERNS = ["Icy Snow", "Polar", "Tundra", "Continental", "Garden", "Elegant", "Meadow", "Modern", "Marine",
  "Archipelago", "High Plains", "Sandstorm", "River", "Monsoon", "Savanna", "Sun", "Ocean", "Jungle", "Fancy", "Pokeball"];
