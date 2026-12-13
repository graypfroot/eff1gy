import { Dex } from "@pkmn/dex";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, await res.text());
    if (existsSync(file)) await rm(tmp);
    else await rename(tmp, file);
  }
  return parseCsv(await readFile(file, "utf8"));
}

const EN = "9";
const LIMITS = { 4: { species: 493, moves: 467, abilities: 123 }, 5: { species: 649, moves: 559, abilities: 164 } };
const genderThreshold = { "-1": 255, 0: 0, 1: 31, 2: 63, 3: 95, 4: 127, 5: 159, 6: 191, 7: 223, 8: 254 };
const FORM_LABEL = { Exclamation: "!", Question: "?" };

const ARCEUS_4 = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "???",
  "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];

export async function buildDs(gen) {
  const max = LIMITS[gen];
  const dex = Dex.forGen(gen);
  const [speciesCsv, expCsv, itemIdx, itemNames, locIdx, locNames] = await Promise.all(
    ["pokemon_species", "experience", "item_game_indices", "item_names", "location_game_indices", "location_names"].map(csv));

  const exp = Array.from({ length: 6 }, () => new Array(101).fill(0));
  for (const r of expCsv) exp[+r.growth_rate_id - 1][+r.level] = +r.experience;

  const abilityId = (name) => {
    const a = dex.abilities.get(name);
    if (!a.exists || a.num < 1 || a.num > max.abilities) throw new Error(`gen ${gen}: bad ability ${name}`);
    return a.num;
  };
  const abilities = [""];
  for (const a of dex.abilities.all()) if (a.num >= 1 && a.num <= max.abilities) abilities[a.num] = a.name;
  for (let i = 1; i <= max.abilities; i++) if (!abilities[i]) throw new Error(`gen ${gen}: missing ability ${i}`);

  const byNum = new Map();
  for (const s of dex.species.all()) if (s.num >= 1 && s.num <= max.species && s.name === s.baseSpecies) byNum.set(s.num, s);
  const rowByNum = new Map(speciesCsv.map((r) => [+r.id, r]));

  const entry = (s, row, name = s.name) => {
    const b = s.baseStats;
    const second = s.abilities[1] && dex.abilities.get(s.abilities[1]).num <= max.abilities ? s.abilities[1] : null;
    const names = second ? [s.abilities[0], second] : [s.abilities[0]];
    const e = {
      n: name,
      t: s.types,
      s: [b.hp, b.atk, b.def, b.spe, b.spa, b.spd],
      g: genderThreshold[row.gender_rate],
      x: +row.growth_rate_id - 1,
      c: +row.capture_rate,
      a: names,
      ai: names.map(abilityId),
    };
    if (gen >= 5 && s.abilities.H) e.h = abilityId(s.abilities.H);
    return e;
  };
  const differs = (a, b) => JSON.stringify([a.t, a.s, a.ai, a.h]) !== JSON.stringify([b.t, b.s, b.ai, b.h]);

  const species = [null];
  const forms = {};
  for (let n = 1; n <= max.species; n++) {
    const s = byNum.get(n);
    const row = rowByNum.get(n);
    if (!s || !row) throw new Error(`gen ${gen}: missing species ${n}`);
    const base = entry(s, row);

    const order = (s.formeOrder ?? [s.name]).map((name) => dex.species.get(name));
    const kept = order.filter((f) => f.exists && !f.isNonstandard && !f.battleOnly);
    if (kept[0] !== order[0] || kept.some((f, i) => f !== order[i])) throw new Error(`gen ${gen}: form order gap in ${s.name}`);
    if (n === 493 && gen === 4) {
      forms[n] = ARCEUS_4;
      base.f = ARCEUS_4.map((type) => ({ ...base, n: type === "Normal" ? base.n : `Arceus-${type}`, t: [type] }));
    } else if (kept.length > 1) {
      forms[n] = kept.map((f, i) => (i === 0 ? s.baseForme || "Normal" : FORM_LABEL[f.forme] ?? f.forme));
      const list = kept.map((f, i) => (i === 0 ? { ...base } : entry(f, row)));
      if (list.some((f) => differs(f, base))) base.f = list;
    }
    species.push(base);
  }

  const moveByNum = new Map();
  for (const m of dex.moves.all()) if (m.num >= 1 && m.num <= max.moves && !moveByNum.has(m.num)) moveByNum.set(m.num, m);
  const moves = [null];
  for (let n = 1; n <= max.moves; n++) {
    const m = moveByNum.get(n);
    if (!m) throw new Error(`gen ${gen}: missing move ${n}`);
    moves.push({ n: m.name, t: m.type, pp: m.pp });
  }

  const itemName = new Map(itemNames.filter((r) => r.local_language_id === EN).map((r) => [r.item_id, r.name]));
  const locName = new Map(locNames.filter((r) => r.local_language_id === EN).map((r) => [r.location_id, r.name]));
  const items = {};
  for (const r of itemIdx) if (+r.generation_id === gen && itemName.has(r.item_id)) items[+r.game_index] = itemName.get(r.item_id);
  const locations = {};
  for (const r of locIdx) {
    if (+r.generation_id !== gen || !locName.has(r.location_id)) continue;
    locations[+r.game_index] ??= locName.get(r.location_id);
  }

  await writeFile(join(outDir, `gen${gen}.json`), JSON.stringify({ species, exp, moves, items, locations, abilities, forms }));
  console.log(`gen ${gen}: species ${species.length - 1} (${Object.keys(forms).length} with forms, ` +
    `${species.filter((s) => s?.f).length} with differing forms), moves ${moves.length - 1}, abilities ${abilities.length - 1}, ` +
    `items ${Object.keys(items).length}, locations ${Object.keys(locations).length}`);
}
