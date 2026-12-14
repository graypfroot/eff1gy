import { Dex } from "@pkmn/dex";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "encounters.json");
const work = join(tmpdir(), "eff1gy-pret");
mkdirSync(work, { recursive: true });

const PATHS = [
  "/src/data/wild_encounters.json", "/data/maps/*/map.json", "/data/maps/*/scripts.inc",
  "/src/data/region_map/region_map_sections.json", "/src/tv.c", "/data/scripts/*.inc",
];

function repo(name) {
  const dir = join(work, name);
  if (!existsSync(dir)) {
    execFileSync("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", `https://github.com/pret/${name}.git`, dir]);
  }
  execFileSync("git", ["-C", dir, "sparse-checkout", "set", "--no-cone", ...PATHS]);
  return dir;
}

const missing = new Set();
function species(constant) {
  const id = constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "");
  const s = Dex.species.get(id);
  if (!s?.exists || s.num < 1) {
    missing.add(constant);
    return 0;
  }
  return s.num;
}

const SPECIAL = {
  SPECIES_LATIAS_OR_LATIOS: [380, 381],
  SPECIES_GROUDON_OR_KYOGRE: [382, 383],
  PLAYER_STARTER_SPECIES: [1, 4, 7],
};
const many = (c) => SPECIAL[c] ?? [species(c)].filter(Boolean);

const emerald = repo("pokeemerald");
const firered = repo("pokefirered");
const ruby = repo("pokeruby");

const sections = (dir) =>
  new Map(JSON.parse(readFileSync(join(dir, "src/data/region_map/region_map_sections.json"), "utf8")).map_sections.map((s, i) => [s.id, i]));
const SECTIONS = new Map([[emerald, sections(emerald)], [ruby, sections(ruby)], [firered, sections(firered)]]);

function maps(dir) {
  const table = SECTIONS.get(dir);
  const byId = new Map();
  for (const name of readdirSync(join(dir, "data/maps"))) {
    const file = join(dir, "data/maps", name, "map.json");
    if (!existsSync(file)) continue;
    const m = JSON.parse(readFileSync(file, "utf8"));
    const sec = table.get(m.region_map_section);
    if (sec !== undefined) byId.set(m.id, { name, sec });
  }
  return byId;
}

const games = {};
const add = (game, sec, sp, lo, hi) => {
  if (!sp || lo < 1 || lo > 100) return;
  const t = (games[game] ??= {});
  const list = (t[sec] ??= []);
  if (!list.some(([s, a, b]) => s === sp && a === lo && b === hi)) list.push([sp, lo, hi]);
};

const VERSIONS = {
  [emerald]: { E: 3 },
  [ruby]: { RUBY: 2, SAPPHIRE: 1 },
  [firered]: { FIRERED: 4, LEAFGREEN: 5 },
};

function wild(dir, byId) {
  const versions = VERSIONS[dir];
  const json = JSON.parse(readFileSync(join(dir, "src/data/wild_encounters.json"), "utf8"));
  for (const group of json.wild_encounter_groups) {
    for (const e of group.encounters) {
      const map = byId.get(e.map);
      if (!map) continue;
      const suffix = e.base_label.match(/_(Ruby|Sapphire|FireRed|LeafGreen)$/)?.[1]?.toUpperCase();
      const targets = suffix ? [versions[suffix]] : Object.values(versions);
      for (const field of ["land_mons", "water_mons", "rock_smash_mons", "fishing_mons"]) {
        for (const mon of e[field]?.mons ?? []) {
          for (const g of targets) add(g, map.sec, species(mon.species), mon.min_level, mon.max_level);
        }
      }
    }
  }
}

function parse(lines, version, hit) {
  const vars = new Map();
  const cases = new Map();
  for (const line of lines) {
    const set = line.match(/setvar\s+(VAR_\w+),\s*(SPECIES_\w+)/);
    if (set) vars.set(set[1], [...(vars.get(set[1]) ?? []), ...many(set[2])]);
    const sw = line.match(/case\s+(SPECIES_\w+),\s*(\w+)/);
    if (sw) cases.set(sw[2], many(sw[1]));
  }
  const stack = [];
  let label = "";
  for (const line of lines) {
    const t = line.trim();
    const lab = t.match(/^(\w+)::?/);
    if (lab) label = lab[1];
    const ifdef = t.match(/^\.ifdef\s+(\w+)/);
    if (ifdef) { stack.push(ifdef[1] === version); continue; }
    if (t.startsWith(".ifndef")) { stack.push(t.split(/\s+/)[1] !== version); continue; }
    if (t === ".else") { stack.push(!stack.pop()); continue; }
    if (t === ".endif") { stack.pop(); continue; }
    if (stack.includes(false)) continue;
    const cmd = t.match(/^(givemon|setwildbattle)\s+(\w+),\s*(\d+)/);
    if (!cmd) continue;
    const who = cmd[2].startsWith("VAR_") ? (cases.get(label) ?? vars.get(cmd[2]) ?? []) : many(cmd[2]);
    hit(label, who, Number(cmd[3]));
  }
}

function scripts(dir, byId) {
  const shared = join(dir, "data/scripts");
  const files = existsSync(shared) ? readdirSync(shared).filter((f) => f.endsWith(".inc") && f !== "debug.inc") : [];
  for (const [version, game] of Object.entries(VERSIONS[dir])) {
    for (const { name, sec } of byId.values()) {
      const file = join(dir, "data/maps", name, "scripts.inc");
      if (!existsSync(file)) continue;
      parse(readFileSync(file, "utf8").split(/\r?\n/), version, (_, who, level) => {
        for (const sp of who) add(game, sec, sp, level, level);
      });
    }
    for (const f of files) {
      const lines = readFileSync(join(shared, f), "utf8").split(/\r?\n/);
      const secsFor = (label) => {
        const prefix = label.split("_EventScript")[0];
        if (prefix === label) return [];
        return [...byId.values()].filter((m) => m.name === prefix || m.name.endsWith(prefix)).map((m) => m.sec);
      };
      const all = [...new Set(lines.map((l) => l.trim().match(/^(\w+)::?/)?.[1]).filter(Boolean).flatMap(secsFor))];
      parse(lines, version, (label, who, level) => {
        const secs = secsFor(label);
        for (const at of secs.length ? secs : all) for (const sp of who) add(game, at, sp, level, level);
      });
    }
  }
}

function outbreaks(dir, byId) {
  const file = join(dir, "src/tv.c");
  if (!existsSync(file)) return;
  const src = readFileSync(file, "utf8");
  const block = src.match(/[sg]PokeOutbreakSpeciesList\[\d*\]\s*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "";
  for (const entry of block.split(/\},?\s*\{/)) {
    const sp = entry.match(/\.species\s*=\s*(SPECIES_\w+)/)?.[1];
    const level = Number(entry.match(/\.level\s*=\s*(\d+)/)?.[1]);
    const map = entry.match(/MAP_NUM\((MAP_\w+)\)/)?.[1];
    const where = map ? byId.get(map)?.sec : SECTIONS.get(dir).get(entry.match(/\.location\s*=\s*(MAPSEC_\w+)/)?.[1]);
    if (!sp || !level || where === undefined) continue;
    for (const game of Object.values(VERSIONS[dir])) add(game, where, species(sp), level, level);
  }
}

for (const dir of [emerald, ruby, firered]) {
  const byId = maps(dir);
  wild(dir, byId);
  scripts(dir, byId);
  outbreaks(dir, byId);
}

const sec = (id) => SECTIONS.get(emerald).get(id);
for (const g of [1, 2, 3]) {
  for (const sp of [252, 255, 258]) add(g, sec("MAPSEC_ROUTE_101"), sp, 5, 5);
  add(g, sec("MAPSEC_ROUTE_119"), 349, 20, 25);
  for (const sp of [380, 381]) add(g, "*", sp, 40, 40);
}
for (const sp of [380, 381]) add(3, sec("MAPSEC_SOUTHERN_ISLAND"), sp, 50, 50);
for (const g of [1, 2]) for (const sp of [382, 383]) add(g, sec("MAPSEC_CAVE_OF_ORIGIN"), sp, 45, 45);
for (const g of [4, 5]) for (const sp of [243, 244, 245]) add(g, "*", sp, 50, 50);

const prevo = {};
for (const s of Dex.species.all()) {
  if (s.num < 1 || s.forme || !s.prevo) continue;
  const p = Dex.species.get(s.prevo);
  if (p.exists && p.num !== s.num) prevo[s.num] = p.num;
}

for (const t of Object.values(games)) for (const list of Object.values(t)) list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
await writeFile(out, JSON.stringify({ prevo, games }));
const count = Object.values(games).reduce((n, t) => n + Object.values(t).reduce((k, l) => k + l.length, 0), 0);
console.log(`${count} encounter entries for games ${Object.keys(games).join(", ")}`);
if (missing.size) console.log("unknown species:", [...missing].join(" "));
