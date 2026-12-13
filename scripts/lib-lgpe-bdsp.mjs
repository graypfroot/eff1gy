import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(here, ".cache");
export const outDir = join(here, "..", "src", "data");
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

export async function csv(name) {
  await mkdir(cacheDir, { recursive: true });
  const file = join(cacheDir, `${name}.csv`);
  if (!existsSync(file)) {
    const res = await fetch(`${BASE}/${name}.csv`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, await res.text());
    await rename(tmp, file).catch(() => {});
  }
  return parseCsv(await readFile(file, "utf8"));
}

const EN = "9";
const genderThreshold = { "-1": 255, 0: 0, 1: 31, 2: 63, 3: 95, 4: 127, 5: 159, 6: 191, 7: 223, 8: 254 };
const toId = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function loadTables() {
  const [speciesCsv, expCsv, itemIdx, itemNames, pokemonCsv] = await Promise.all(
    ["pokemon_species", "experience", "item_game_indices", "item_names", "pokemon"].map(csv));
  const exp = Array.from({ length: 6 }, () => new Array(101).fill(0));
  for (const r of expCsv) exp[+r.growth_rate_id - 1][+r.level] = +r.experience;
  const itemName = new Map(itemNames.filter((r) => r.local_language_id === EN).map((r) => [r.item_id, r.name]));
  const speciesRow = new Map(speciesCsv.map((r) => [+r.id, r]));
  const size = new Map(pokemonCsv.map((r) => [toId(r.identifier), r]));
  const defaultSize = new Map(pokemonCsv.filter((r) => r.is_default === "1").map((r) => [+r.species_id, r]));

  const items = (gen, max) => {
    const out = {};
    for (const r of itemIdx) {
      if (+r.generation_id === gen && +r.game_index <= max && itemName.has(r.item_id)) out[+r.game_index] = itemName.get(r.item_id);
    }
    return out;
  };

  const entry = (dex, s, withSize) => {
    const row = speciesRow.get(s.num);
    if (!row) throw new Error(`missing species row ${s.num}`);
    const b = s.baseStats;
    const a0 = s.abilities[0];
    const names = [a0, s.abilities[1] ?? a0, s.abilities.H ?? a0];
    const e = {
      n: s.name === "Nidoran-F" ? "Nidoran♀" : s.name === "Nidoran-M" ? "Nidoran♂" : s.name,
      t: s.types,
      s: [b.hp, b.atk, b.def, b.spe, b.spa, b.spd],
      g: genderThreshold[row.gender_rate],
      x: +row.growth_rate_id - 1,
      c: +row.capture_rate,
      a: names,
      ai: names.map((n) => {
        const id = dex.abilities.get(n).num;
        if (!(id > 0)) throw new Error(`${s.name}: unknown ability ${n}`);
        return id;
      }),
    };
    if (withSize) {
      const r = size.get(toId(s.name)) ?? defaultSize.get(s.num);
      if (!r) throw new Error(`missing size for ${s.name}`);
      e.h = +r.height * 10;
      e.w = +r.weight;
    }
    return e;
  };

  return { exp, items, entry };
}

export function baseSpecies(dex) {
  const byNum = new Map();
  for (const s of dex.species.all()) if (s.num >= 1 && s.name === s.baseSpecies) byNum.set(s.num, s);
  return byNum;
}

export function buildMoves(dex, maxMove, pp = {}) {
  const byNum = new Map();
  for (const m of dex.moves.all()) if (m.num >= 1 && m.num <= maxMove && !byNum.has(m.num)) byNum.set(m.num, m);
  const moves = [null];
  let missing = 0;
  for (let n = 1; n <= maxMove; n++) {
    const m = byNum.get(n) ?? (n >= 623 && n <= 657 && n % 2 === 1 ? byNum.get(n - 1) : undefined);
    if (!m) { moves.push(null); missing++; continue; }
    moves.push({ n: m.name, t: m.type, pp: pp[m.id] ?? m.pp });
  }
  return { moves, missing };
}

export function buildAbilities(dex, max) {
  const out = new Array(max + 1).fill("");
  out[0] = "None";
  for (const a of dex.abilities.all()) if (a.num >= 1 && a.num <= max) out[a.num] = a.name;
  return out;
}
