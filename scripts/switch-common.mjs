import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(here, ".cache");
const outDir = join(here, "..", "src", "data");
const BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv";
const EN = "9";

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
    await writeFile(file, await res.text());
  }
  return parseCsv(await readFile(file, "utf8"));
}

const GENDER = { 0: 0, 1: 31, 2: 63, 3: 95, 4: 127, 5: 159, 6: 191, 7: 223, 8: 254 };

function genderThreshold(s) {
  if (s.gender === "N") return 255;
  if (s.gender === "F") return 254;
  if (s.gender === "M") return 0;
  return GENDER[Math.round((s.genderRatio?.F ?? 0.5) * 8)];
}

const plain = (s) => s.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toLowerCase();

const RENAME = { "Nidoran-F": "Nidoran♀", "Nidoran-M": "Nidoran♂" };

const STORED = new Set(["Xerneas-Neutral"]);
// pokeapi has these three on slow. dipplin is erratic like applin and hydrapple, the teacups are medium fast, real saves agree
const GROWTH = { 1011: 5, 1012: 2, 1013: 2 };

export async function build({ file, dex, itemGen, maxSpecies, maxMove, maxItem, hasSpecies, hasForm = () => true, hasMove, locationGen, keepLocation = () => true, extraLocations = {}, extraItems = {}, pp = {}, body = null }) {
  const [speciesCsv, expCsv, itemIdx, itemNames, locIdx, locNames] = await Promise.all(
    ["pokemon_species", "experience", "item_game_indices", "item_names", "location_game_indices", "location_names"].map(csv));

  const exp = Array.from({ length: 6 }, () => new Array(101).fill(0));
  for (const r of expCsv) exp[+r.growth_rate_id - 1][+r.level] = +r.experience;
  const row = new Map(speciesCsv.map((r) => [+r.id, r]));

  // the dex has three of the ruin abilities down as 284
  const RUIN = { "Tablets of Ruin": 286, "Beads of Ruin": 287 };
  const abilityId = (name) => RUIN[name] ?? dex.abilities.get(name).num;
  const info = (s, national) => {
    const r = row.get(national);
    const b = s.baseStats;
    const a0 = s.abilities[0];
    const names = [a0, s.abilities[1] ?? a0, s.abilities.H ?? a0];
    return {
      n: RENAME[s.name] ?? s.name,
      t: s.types,
      s: [b.hp, b.atk, b.def, b.spe, b.spa, b.spd],
      g: genderThreshold(s),
      x: (GROWTH[national] ?? +r.growth_rate_id) - 1,
      c: +r.capture_rate,
      a: names,
      ai: names.map(abilityId),
    };
  };
  const differs = (a, b) => JSON.stringify([a.t, a.s, a.ai, a.g]) !== JSON.stringify([b.t, b.s, b.ai, b.g]);

  const byNum = new Map();
  for (const s of dex.species.all()) {
    if (s.num >= 1 && s.num <= maxSpecies && s.name === s.baseSpecies) byNum.set(s.num, s);
  }
  const species = [null];
  let formCount = 0;
  for (let n = 1; n <= maxSpecies; n++) {
    const s = byNum.get(n);
    if (!s || !row.has(n)) throw new Error(`missing species ${n}`);
    if (!hasSpecies(s)) { species.push(null); continue; }
    const entry = info(s, n);
    const order = (s.formeOrder ?? [s.name]).filter((name) => !name.endsWith("-Gmax"));
    if (order.length > 1) {
      const forms = order.map((name) => {
        const f = dex.species.get(name);
        if (!f.exists) return null;
        return (name === s.name || STORED.has(name) ? hasForm(f) : hasSpecies(f)) ? f : null;
      });
      entry.fn = forms.map((f) => (f === null ? null : f.name === s.name ? "" : f.forme || f.name.slice(s.name.length + 1)));
      entry.fn = entry.fn.map((label, i) => (label !== null && entry.fn.indexOf(label) < i ? `${label || "Normal"} (alt)` : label));
      const data = forms.map((f) => (f ? { ...info(f, n), n: RENAME[f.name] ?? f.name.normalize("NFC") } : null));
      if (data.some((d) => d && differs(d, entry))) {
        entry.f = data.map((d) => d ?? null);
        formCount += data.filter(Boolean).length - 1;
      }
    }
    if (body) (entry.f ?? [entry]).forEach((x, j) => { if (x) [x.h, x.w] = body[`${n}-${j}`] ?? body[`${n}-0`]; });
    if (body && entry.f) [entry.h, entry.w] = body[`${n}-0`];
    species.push(entry);
  }

  const moveByNum = new Map();
  for (const m of dex.moves.all()) {
    if (m.num < 1 || m.num > maxMove || m.isZ || m.isMax) continue;
    const cur = moveByNum.get(m.num);
    if (!cur || m.name.length < cur.name.length) moveByNum.set(m.num, m);
  }
  const moves = [null];
  for (let n = 1; n <= maxMove; n++) {
    const m = moveByNum.get(n);
    moves.push(m && hasMove(m) ? { n: m.name, t: m.type, pp: pp[n] ?? m.pp } : null);
  }

  const itemName = new Map(itemNames.filter((r) => r.local_language_id === EN).map((r) => [r.item_id, r.name]));
  const items = {};
  for (let gen = 4; gen <= itemGen; gen++) {
    for (const r of itemIdx) {
      if (+r.generation_id === gen && +r.game_index <= maxItem && +r.game_index > 0 && itemName.has(r.item_id)) {
        items[+r.game_index] = itemName.get(r.item_id);
      }
    }
  }
  let fromDex = 0, renamed = 0;
  for (const it of dex.items.all()) {
    if (it.num < 1 || it.num > maxItem || it.isNonstandard === "CAP" || it.isNonstandard === "Custom") continue;
    const cur = items[it.num];
    // gen 2 berries, mail and bows reuse the numbers of the items that replaced them
    if (cur !== undefined && ((it.gen === 2 && it.isNonstandard === "Past") || plain(cur) === plain(it.name))) continue;
    if (cur === undefined) fromDex++;
    else renamed++;
    items[it.num] = it.name;
  }

  for (const [id, name] of Object.entries(extraItems)) items[id] ??= name;

  const locName = new Map(locNames.filter((r) => r.local_language_id === EN).map((r) => [r.location_id, r.name]));
  const locations = { ...extraLocations };
  if (locationGen) {
    for (const r of locIdx) {
      if (+r.generation_id === locationGen && locName.has(r.location_id) && keepLocation(+r.game_index)) {
        locations[+r.game_index] = locName.get(r.location_id);
      }
    }
  }

  const abilities = [];
  for (const a of dex.abilities.all()) if (a.num > 0 && !a.isNonstandard) abilities[abilityId(a.name)] = a.name;
  for (let i = 0; i < abilities.length; i++) abilities[i] ??= "";

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, file), JSON.stringify({ species, exp, moves, items, locations, abilities }));
  console.log(`${file}: species ${species.filter(Boolean).length}/${maxSpecies}, extra forms ${formCount}, ` +
    `moves ${moves.filter(Boolean).length}/${maxMove}, items ${Object.keys(items).length} ` +
    `(${fromDex} only in Showdown, ${renamed} named differently by PokeAPI), ` +
    `locations ${Object.keys(locations).length}, abilities ${abilities.filter(Boolean).length}`);
}
