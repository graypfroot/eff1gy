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

function repo(name, paths = PATHS) {
  const dir = join(work, name);
  if (!existsSync(dir)) {
    execFileSync("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", `https://github.com/pret/${name}.git`, dir]);
  }
  execFileSync("git", ["-C", dir, "sparse-checkout", "set", "--no-cone", ...paths]);
  return dir;
}

const missing = new Set();
function species(constant) {
  const id = constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "");
  const s = Dex.species.get(id);
  if (!s?.exists || s.num < 1) {
    if (constant !== "SPECIES_NONE") missing.add(constant);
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
  if (sp === undefined || sp === null || sp < 0 || (!sp && lo !== 1) || lo < 1 || lo > 100 || sec < 0) return;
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

const outbreakList = [];
function outbreaks(dir, byId) {
  const file = join(dir, "src/tv.c");
  if (!existsSync(file)) return;
  const src = readFileSync(file, "utf8");
  // ruby calls it gPokeOutbreakSpeciesList, emerald calls it sPokeOutbreakSpeciesList. cool cool
  const block = src.match(/[sg]PokeOutbreakSpeciesList\[\d*\]\s*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "";
  for (const entry of block.split(/\},?\s*\{/)) {
    const sp = entry.match(/\.species\s*=\s*(SPECIES_\w+)/)?.[1];
    const level = Number(entry.match(/\.level\s*=\s*(\d+)/)?.[1]);
    const map = entry.match(/MAP_NUM\((MAP_\w+)\)/)?.[1];
    const where = map ? byId.get(map)?.sec : SECTIONS.get(dir).get(entry.match(/\.location\s*=\s*(MAPSEC_\w+)/)?.[1]);
    if (!sp || !level || where === undefined) continue;
    for (const game of Object.values(VERSIONS[dir])) {
      add(game, where, species(sp), level, level);
      outbreakList.push([game, where, species(sp), level]);
    }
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

const platinum = repo("pokeplatinum", [
  "/res/field/maps/*/encounters.json", "/res/field/maps/*/header.json", "/res/field/maps/*/scripts.s",
  "/res/field/maps/encounters_*.json", "/res/text/location_names.json", "/src/overlay005/honey_tree.c",
]);
{
  const PT = 12;
  const names = JSON.parse(readFileSync(join(platinum, "res/text/location_names.json"), "utf8")).messages.map((m) => m.id);
  const root = join(platinum, "res/field/maps");
  const read = (f) => JSON.parse(readFileSync(f, "utf8"));
  const lookout = read(join(root, "encounters_great_marsh_lookout.json"));
  const marsh = Object.values(lookout).flat().filter((x) => typeof x === "string");
  const locOf = new Map();
  for (const dir of readdirSync(root)) {
    const header = join(root, dir, "header.json");
    if (!existsSync(header)) continue;
    const at = names.indexOf(read(header).locationName);
    if (at < 0) continue;
    locOf.set(dir, at);
    const encFile = join(root, dir, "encounters.json");
    if (existsSync(encFile)) {
      const e = read(encFile);
      const land = e.land_encounters ?? [];
      const swap = { 0: e.swarms?.[0], 1: e.swarms?.[1], 4: e.radar?.[0], 5: e.radar?.[1], 10: e.radar?.[2], 11: e.radar?.[3] };
      land.forEach((slot, i) => {
        const extra = [swap[i]];
        if (i === 2 || i === 3) extra.push(e.day?.[i - 2], e.night?.[i - 2]);
        if (i === 6 || i === 7) extra.push(...(e.daily_encounters ?? []), ...(dir.startsWith("great_marsh") ? marsh : []));
        if (i === 8 || i === 9) for (const g of ["ruby", "sapphire", "emerald", "firered", "leafgreen"]) extra.push(e[g]?.[i - 8]);
        for (const c of [slot.species, ...extra]) if (c) add(PT, at, species(c), slot.level, slot.level);
      });
      for (const k of ["surf_encounters", "old_rod_encounters", "good_rod_encounters", "super_rod_encounters"]) {
        for (const slot of e[k] ?? []) if (slot.species !== "SPECIES_NONE") add(PT, at, species(slot.species), slot.level_min, slot.level_max);
      }
    }
    const script = join(root, dir, "scripts.s");
    if (!existsSync(script)) continue;
    for (const line of readFileSync(script, "utf8").split(/\r?\n/)) {
      const cmd = line.trim().match(/^(Start\w*(?:Battle|Encounter)|GivePokemon)\s+(\w+),\s*(\d+)/);
      if (!cmd || /Trainer|Tag|Link|Server|Client|First/.test(cmd[1])) continue;
      const level = Number(cmd[3]);
      const who = cmd[2] === "VAR_REVIVED_POKEMON_SPECIES" ? [138, 140, 142, 345, 347, 408, 410]
        : dir === "route_201" && cmd[2].startsWith("VAR_") ? [387, 390, 393]
        : cmd[2].startsWith("SPECIES_") ? [species(cmd[2])] : [];
      for (const sp of who) add(PT, at, sp, level, level);
    }
  }
  const honey = readFileSync(join(platinum, "src/overlay005/honey_tree.c"), "utf8");
  const trees = [...(honey.match(/sHoneyTreeMapHeaderIDs[^{]*\{([^}]*)\}/)?.[1] ?? "").matchAll(/MAP_HEADER_(\w+)/g)].map((x) => x[1].toLowerCase());
  const honeyMons = Object.values(read(join(root, "encounters_honey_tree.json"))).flat();
  for (const t of trees) {
    const at = locOf.get(t) ?? locOf.get(t.replace(/_(north|south|east|west|outside)$/, ""));
    if (at === undefined) { console.log("no honey tree map", t); continue; }
    for (const c of honeyMons) add(PT, at, species(c), 5, 15);
  }
  const coronet = [...locOf].find(([d]) => d === "mt_coronet_b1f")?.[1];
  if (coronet !== undefined) add(PT, coronet, 349, 10, 20);
  for (const sp of [481, 488]) add(PT, "*", sp, 50, 50);
  for (const sp of [144, 145, 146]) add(PT, "*", sp, 60, 60);

  const diamond = repo("pokediamond", [
    "/files/fielddata/encountdata/d_enc_data/*.bin", "/files/fielddata/encountdata/p_enc_data/*.bin",
    "/arm9/src/map_header.c", "/include/constants/map_sections.h",
  ]);
  const english = JSON.parse(readFileSync(join(platinum, "res/text/location_names.json"), "utf8")).messages.map((m) => m.en_US);
  const named = (n) => english.indexOf(n);
  const dpSecs = new Map([...readFileSync(join(diamond, "include/constants/map_sections.h"), "utf8").matchAll(/#define\s+(MAPSEC_\w+)\s+(\d+)/g)].map((x) => [x[1], Number(x[2])]));
  // dp only ships raw bins so this is platinum's struct read backwards. took way too long
  const decode = (file) => {
    const b = readFileSync(file);
    const dv = new DataView(b.buffer, b.byteOffset, b.length);
    const i32 = (o) => dv.getInt32(o, true);
    const land = [];
    for (let k = 0; k < 12; k++) land.push([dv.getInt8(4 + k * 8), i32(8 + k * 8)]);
    let o = 100;
    const ints = (n) => Array.from({ length: n }, () => { const v = i32(o); o += 4; return v; });
    const swarm = ints(2), day = ints(2), night = ints(2), radar = ints(4);
    ints(6);
    const dual = ints(10);
    const water = () => { o += 4; return Array.from({ length: 5 }, () => { const r = [dv.getInt8(o + 1), dv.getInt8(o), i32(o + 4)]; o += 8; return r; }); };
    const surf = water();
    water();
    return { land, swarm, day, night, radar, dual, water: [...surf, ...water(), ...water(), ...water()] };
  };
  const headerSrc = readFileSync(join(diamond, "arm9/src/map_header.c"), "utf8");
  for (const m of headerSrc.matchAll(/ENCDATA\(NARC_d_enc_data_narc_(\d+)_bin,\s*NARC_p_enc_data_narc_(\d+)_bin\),[^,]*,\s*(MAPSEC_\w+)/g)) {
    const sec = dpSecs.get(m[3]);
    if (sec === undefined) continue;
    for (const [game, folder, num] of [[10, "d_enc_data", m[1]], [11, "p_enc_data", m[2]]]) {
      const e = decode(join(diamond, "files/fielddata/encountdata", folder, `narc_${num}.bin`));
      e.land.forEach(([level, sp], i) => {
        const extra = [];
        if (i < 2) extra.push(e.swarm[i]);
        if (i === 2 || i === 3) extra.push(e.day[i - 2], e.night[i - 2]);
        if (i === 4 || i === 5) extra.push(e.radar[i - 4]);
        if (i === 10 || i === 11) extra.push(e.radar[i - 8]);
        if (i === 8 || i === 9) for (let g = 0; g < 5; g++) extra.push(e.dual[g * 2 + i - 8]);
        for (const x of [sp, ...extra]) if (x > 0 && level > 0) add(game, sec, x, level, level);
      });
      for (const [lo, hi, sp] of e.water) if (sp > 0 && lo > 0) add(game, sec, sp, lo, hi);
    }
  }
  const ptAt = (sp, lv) => Object.entries(games[PT]).filter(([k, v]) => k !== "*" && v.some(([x, a, b]) => x === sp && a === lv && b === lv)).map(([k]) => Number(k));
  const DP_STATIC = [
    [483, 70, 47, [10]], [484, 70, 47, [11]], [480, 50, 50], [482, 50, 50], [485, 50, 70], [486, 1, 70],
    [491, 50, 40], [492, 30, 30], [493, 80, 80], [479, 20, 15], [442, 25, 25], [425, 15, 22], [133, 20, 5],
    [138, 20, 20], [140, 20, 20], [142, 20, 20], [345, 20, 20], [347, 20, 20], [408, 20, 20], [410, 20, 20],
  ];
  for (const [sp, ptLv, lv, only] of DP_STATIC) {
    const where = ptAt(sp, ptLv);
    if (!where.length) console.log("no platinum spot for", sp);
    for (const game of only ?? [10, 11]) for (const sec of where) add(game, sec, sp, lv, lv);
  }
  for (const game of [10, 11]) {
    add(game, named("Turnback Cave"), 487, 70, 70);
    for (const sp of [387, 390, 393]) add(game, named("Lake Verity"), sp, 5, 5);
    for (const sec of new Set(Object.entries(games[PT]).filter(([, v]) => v.some(([x, a, b]) => x === 446 && a === 5 && b === 15)).map(([k]) => Number(k)))) {
      for (const sp of [...honeyMons.map(species), 266, 268]) add(game, sec, sp, 5, 15);
    }
    if (coronet !== undefined) add(game, coronet, 349, 10, 20);
    for (const sp of [481, 488]) add(game, "*", sp, 50, 50);
    for (const n of ["Great Marsh", "Trophy Garden"]) add(game, named(n), 0, 1, 100);
    }

  const flatName = (t) => String(t).toLowerCase().replace(/^sea /, "").replace(/[^a-z0-9]/g, "");
  const dpByName = new Map();
  english.forEach((n, i) => { if (!dpByName.has(flatName(n))) dpByName.set(flatName(n), i); });
  const zones = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "data", "bdsp-locations.txt"), "utf8").split(/\r?\n/).filter(Boolean);
  for (const [bdsp, dp] of [[48, 10], [49, 11]]) {
    zones.forEach((zone, at) => {
      const inner = zone.match(/\(([^)]+)\)/)?.[1];
      const outer = zone.replace(/\s*\(.*\)\s*$/, "");
      const id = [zone, inner, outer].map((x) => x && dpByName.get(flatName(x))).find((x) => x !== undefined);
      if (id === undefined) return;
      for (const [sp, lo, hi] of games[dp][id] ?? []) add(bdsp, at, sp, lo, hi);
    });
    for (const [sp, lo, hi] of games[dp]["*"] ?? []) add(bdsp, "*", sp, lo, hi);
    zones.forEach((zone, at) => {
      if (zone === "Floaroma Town") {
        add(bdsp, at, 151, 1, 1);
        add(bdsp, at, 385, 5, 5);
      }
      // remake bumped heatran to 70 and darkrai to 50, dp had them at 50 and 40
      if (zone.startsWith("Stark Mountain")) add(bdsp, at, 485, 70, 70);
      if (zone.startsWith("Newmoon Island")) add(bdsp, at, 491, 50, 50);
    });
  }
}

const heartgold = repo("pokeheartgold", [
  "/files/fielddata/encountdata/gs_enc_data.json", "/files/arc/headbutt.json", "/files/arc/safari_enc.json",
  "/files/data/mushi/mushi_encount.csv", "/src/data/map_headers.h", "/include/constants/map_sections.h",
  "/files/fielddata/script/scr_seq/*.s",
]);
{
  const VER = { HEARTGOLD: 7, SOULSILVER: 8 };
  // hgss writes HEARTGOLD/SOULSILVER everywhere except headbutt which goes gold/silver. why
  const ALT = { HEARTGOLD: "gold", SOULSILVER: "silver" };
  const pick = (v, ver) => (v && typeof v === "object" && !Array.isArray(v) && (ver in v || ALT[ver] in v) ? v[ver] ?? v[ALT[ver]] : v);
  const secs = new Map([...readFileSync(join(heartgold, "include/constants/map_sections.h"), "utf8").matchAll(/#define\s+(MAPSEC_\w+)\s+(\d+)/g)].map((x) => [x[1], Number(x[2])]));
  const headers = readFileSync(join(heartgold, "src/data/map_headers.h"), "utf8").split(/\n\s*\[MAP_/).slice(1);
  const encAt = new Map();
  const codeAt = new Map();
  for (const h of headers) {
    const sec = secs.get(h.match(/\.mapsec\s*=\s*(MAPSEC_\w+)/)?.[1]);
    if (sec === undefined) continue;
    const enc = h.match(/wildEncounterBank\s*=\s*ENCDATA_(\w+)/)?.[1];
    if (enc && enc !== "NA") encAt.set(enc, [...(encAt.get(enc) ?? []), sec]);
    const code = h.match(/scriptsBank\s*=\s*scr_seq_\d+_(\w+?)_bin/)?.[1];
    if (code) codeAt.set(code, [...(codeAt.get(code) ?? []), sec]);
  }
  const at = (code) => [...new Set([...(encAt.get(code) ?? []), ...(codeAt.get(code) ?? [])])];
  const read = (f) => JSON.parse(readFileSync(join(heartgold, f), "utf8"));
  for (const [ver, game] of Object.entries(VER)) {
    const put = (secList, c, lo, hi) => {
      if (typeof c !== "string" || typeof lo !== "number" || typeof hi !== "number") throw new Error(`odd entry ${JSON.stringify([c, lo, hi])}`);
      for (const sec of secList) add(game, sec, species(c), lo, hi);
    };
    for (const e of read("files/fielddata/encountdata/gs_enc_data.json").encounters) {
      const where = at(e.map);
      if (!where.length) continue;
      (e.land?.mons ?? []).forEach((slot, i) => {
        const level = pick(slot.level, ver);
        const names = Object.values(slot.species).map((x) => pick(x, ver));
        if (i < 2) names.push(pick(e.landSwarm, ver));
        if (i >= 2 && i <= 5) names.push(pick(e.hoenn?.[i < 4 ? 0 : 1], ver), pick(e.sinnoh?.[i < 4 ? 0 : 1], ver));
        for (const c of names) if (c) put(where, c, level, level);
      });
      const ranged = (slot, extra = []) => {
        const lv = pick(slot.level, ver);
        for (const c of [pick(slot.species, ver), ...extra]) if (c && c !== "SPECIES_NONE") put(where, c, pick(lv.min, ver), pick(lv.max, ver));
      };
      (e.surf?.mons ?? []).forEach((slot, i) => ranged(slot, i === 0 ? [pick(e.surfSwarm, ver)] : []));
      (e.rock_smash?.mons ?? []).forEach((slot) => ranged(slot));
      const swarmSlots = { old_rod: [2], good_rod: [0, 2, 3], super_rod: [0, 1, 2, 3, 4] };
      const nightSlot = { good_rod: 3, super_rod: 1 };
      for (const rod of ["old_rod", "good_rod", "super_rod"]) {
        (e.fishing?.[rod]?.mons ?? []).forEach((slot, i) => {
          const extra = [];
          if (swarmSlots[rod].includes(i)) extra.push(pick(e.fishSwarm, ver));
          if (nightSlot[rod] === i) extra.push(pick(e.nightFish, ver));
          ranged(slot, extra);
        });
      }
    }
    for (const t of read("files/arc/headbutt.json").tables) {
      const where = at(t.Map);
      for (const mon of [...t.CommonMons, ...t.RareMons, ...t.SecretMons]) put(where, pick(mon.species, ver), pick(mon.minLevel, ver), pick(mon.maxLevel, ver));
    }
    const safari = new Map();
    const walk = (x) => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (!x || typeof x !== "object") return;
      if (typeof x.species === "string" && typeof x.level === "number") {
        const [lo, hi] = safari.get(x.species) ?? [x.level, x.level];
        safari.set(x.species, [Math.min(lo, x.level), Math.max(hi, x.level)]);
      }
      Object.values(x).forEach(walk);
    };
    walk(read("files/arc/safari_enc.json"));
    for (const [c, [lo, hi]] of safari) put([secs.get("MAPSEC_SAFARI_ZONE")], c, lo, hi);
    for (const row of readFileSync(join(heartgold, "files/data/mushi/mushi_encount.csv"), "utf8").split(/\r?\n/).slice(1)) {
      const [c, lo, hi] = row.split(",");
      if (c?.startsWith("SPECIES_")) put([secs.get("MAPSEC_NATIONAL_PARK")], c, Number(lo), Number(hi));
    }
    const dir = join(heartgold, "files/fielddata/script/scr_seq");
    for (const f of readdirSync(dir)) {
      const code = f.match(/^scr_seq_\d+_(\w+)\.s$/)?.[1];
      const where = code ? codeAt.get(code) ?? [] : [];
      if (!where.length) continue;
      const src = readFileSync(join(dir, f), "utf8");
      if (!/GiveMon|WildBattle|RocketTrapBattle/.test(src)) continue;
      const values = new Map();
      for (const m of src.matchAll(/(?:SetVar|SetOrCopyVar)\s+(VAR_\w+),\s*(SPECIES_\w+|\d+)/g)) {
        values.set(m[1], [...(values.get(m[1]) ?? []), m[2]]);
      }
      const sp = (x) => (x.startsWith("SPECIES_") ? [species(x)] : /^\d+$/.test(x) ? [Number(x)]
        : x === "VAR_UNK_407F" || /Fossil/.test(src) && x.startsWith("VAR_") && !values.has(x) ? [138, 140, 142, 345, 347, 408, 410]
        : (values.get(x) ?? []).map((v) => (v.startsWith("SPECIES_") ? species(v) : Number(v))));
      const lv = (x) => (/^\d+$/.test(x) ? [Number(x)] : (values.get(x) ?? []).filter((v) => /^\d+$/.test(v)).map(Number));
      for (const m of src.matchAll(/^\s+(GiveMon|WildBattle|RocketTrapBattle)\s+(\w+),\s*(\w+)/gm)) {
        for (const s of sp(m[2])) for (const l of lv(m[3])) if (s > 0 && s <= 493) for (const sec of where) add(game, sec, s, l, l);
      }
    }
    for (const s of [152, 155, 158]) add(game, secs.get("MAPSEC_NEW_BARK_TOWN"), s, 5, 5);
    for (const s of [243, 244]) add(game, "*", s, 40, 40);
    for (const s of [380, 381]) add(game, "*", s, 35, 35);
    add(game, secs.get("MAPSEC_ILEX_FOREST"), 172, 30, 30);
    add(game, secs.get("MAPSEC_ROUTE_35"), 21, 20, 20);
    add(game, secs.get("MAPSEC_CIANWOOD_CITY"), 213, 20, 20);
  }
}

const denSpots = {};
{
  const csv = async (name) => {
    const res = await fetch(`https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/${name}.csv`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return (await res.text()).trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
  };
  const GAME = {
    sword: 44, "the-isle-of-armor-sword": 44, "the-crown-tundra-sword": 44,
    shield: 45, "the-isle-of-armor-shield": 45, "the-crown-tundra-shield": 45,
  };
  const [versions, areas, indices, mons, rows, locs, slotRows, methods] = await Promise.all(
    ["versions", "location_areas", "location_game_indices", "pokemon", "encounters", "locations", "encounter_slots", "encounter_methods"].map(csv),
  );
  const flat = (t) => String(t).toLowerCase().replace(/^galar-/, "").replace(/[^a-z0-9]/g, "");
  const ours = Object.entries(JSON.parse(readFileSync(join(dirname(out), "swsh.json"), "utf8")).locations);
  const byName = new Map(locs.map((r) => [r[0], ours.find(([, v]) => flat(v) === flat(r[2]))?.[0]]));
  const methodOf = new Map(slotRows.map((r) => [r[0], methods.find((x) => x[0] === r[2])?.[1]]));
  const dumped = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "data", "swsh-encounters.json"), "utf8"));
  const covered = new Set(dumped.covered);
  const WILD = new Set(["walk", "overworld", "overworld-water", "overworld-flying", "overworld-dirt"]);
  const dens = new Set();
  denSpots[44] = denSpots[45] = [];
  const game = new Map(versions.map((r) => [r[0], GAME[r[2]]]));
  const areaLoc = new Map(areas.map((r) => [r[0], r[1]]));
  const index = new Map(indices.filter((r) => r[1] === "8").map((r) => [r[0], Number(r[2])]));
  for (const [loc, at] of byName) if (!index.has(loc) && at !== undefined) index.set(loc, Number(at));
  const speciesOf = new Map(mons.map((r) => [r[0], Number(r[2])]));
  for (const [, ver, area, slot, mon, lo, hi] of rows) {
    const g = game.get(ver);
    const at = g && index.get(areaLoc.get(area));
    const sp = speciesOf.get(mon);
    if (!g || at === undefined || at >= 30000 || !sp) continue;
    const how = methodOf.get(slot);
    if (how === "max-raid") dens.add(at);
    if (how === "max-raid" || how === "dynamax-adventure" || (WILD.has(how) && covered.has(at))) continue;
    add(g, at, sp, Number(lo), Number(hi));
  }
  for (const g of [44, 45]) {
    for (const [at, list] of Object.entries(dumped[g])) for (const [sp, lo, hi] of list) add(g, Number(at), sp, lo, hi);
    for (const v of [44, 45]) for (const [sp, lo, hi] of dumped.lair[v]) add(g, 244, sp, lo, hi);
    for (const at of dens) if (at !== 244) for (const sp of dumped.raids[g]) add(g, at, sp, 15, 70);
    denSpots[g] = [...dens].filter((at) => at !== 244).sort((a, b) => a - b);
    for (const sp of [144, 145, 146]) add(g, "*", sp, 70, 70);
    add(g, 210, 486, 100, 100);
  }
  add(44, 8, 888, 70, 70);
  add(45, 8, 889, 70, 70);
  // pokeapi only lists binacle in galar mine 2 for sword. its in shield too. so anything thats not an exclusive gets shared
  const ALOLA = { sun: 30, moon: 31, "ultra-sun": 32, "ultra-moon": 33 };
  const alola = new Map(versions.map((r) => [r[0], ALOLA[r[2]]]));
  const index7 = new Map(indices.filter((r) => r[1] === "7").map((r) => [r[0], Number(r[2])]));
  for (const [, ver, area, , mon, lo, hi] of rows) {
    const g = alola.get(ver);
    const at = g && index7.get(areaLoc.get(area));
    const sp = speciesOf.get(mon);
    if (!g || at === undefined || at >= 30000 || !sp) continue;
    add(g, at, sp, Number(lo), Number(hi));
  }
  const OLDER = { black: [21, "5"], white: [20, "5"], "black-2": [23, "5"], "white-2": [22, "5"], x: [24, "6"], y: [25, "6"], "alpha-sapphire": [26, "6"], "omega-ruby": [27, "6"] };
  const older = new Map(versions.map((r) => [r[0], OLDER[r[2]]]));
  const indexOf = { 5: new Map(indices.filter((r) => r[1] === "5").map((r) => [r[0], Number(r[2])])), 6: new Map(indices.filter((r) => r[1] === "6").map((r) => [r[0], Number(r[2])])) };
  for (const [, ver, area, , mon, lo, hi] of rows) {
    const [g, gen] = older.get(ver) ?? [];
    const at = g && indexOf[gen].get(areaLoc.get(area));
    const sp = speciesOf.get(mon);
    if (!g || at === undefined || at >= 30000 || !sp) continue;
    add(g, at, sp, Number(lo), Number(hi));
  }
  for (const g of [32, 33]) for (const sp of [72, 456, 458, 226]) add(g, 58, sp, 14, 22);
  for (const g of [30, 31]) {
    for (const sp of [185, 438, 440]) add(g, 52, sp, 13, 21);
    add(g, 94, 170, 12, 20);
    for (const sp of [734, 19]) add(g, 46, sp, 10, 12);
    add(g, 110, 739, 24, 30);
  }
  for (const g of [30, 31, 32, 33]) for (const lv of [30, 50]) add(g, 118, 718, lv, lv);
  const has = (g) => new Set(Object.values(games[g] ?? {}).flat().map(([sp]) => sp).filter(Boolean));
  for (const [a, b] of [[44, 45], [30, 31], [32, 33]]) {
    const [inA, inB] = [has(a), has(b)];
    for (const [from, to, other] of [[a, b, inB], [b, a, inA]]) {
      for (const [at, list] of Object.entries(games[from] ?? {})) {
        for (const [sp, lo, hi] of list) if (sp && other.has(sp)) add(to, at, sp, lo, hi);
      }
    }
  }
}

{
  for (const file of ["gen5-encounters.json", "gen6-encounters.json", "lgpe-encounters.json", "za-encounters.json", "pla-encounters.json"]) {
    const dumped = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "data", file), "utf8"));
    for (const [g, places] of Object.entries(dumped)) {
      for (const [at, list] of Object.entries(places)) for (const [sp, lo, hi] of list) add(Number(g), at === "*" ? "*" : Number(at), sp, lo, hi);
    }
  }
}

// scarlet and violet share one list per region, so that's how it's kept
const sv = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "data", "sv-encounters.json"), "utf8"));

{
  const L5 = JSON.parse(readFileSync(join(dirname(out), "gen5.json"), "utf8")).locations;
  const at = (name) => Object.keys(L5).filter((k) => L5[k] === name).map(Number);
  const put = (gs, place, names, lo, hi = lo) => {
    for (const g of gs) for (const a of place === "*" ? ["*"] : at(place)) for (const n of names) add(g, a, Dex.species.get(n).num, lo, hi);
  };
  const [B, W, B2, W2] = [[21], [20], [23], [22]];
  const swarms = (black, white, list) => {
    for (const [place, both, b = [], w = []] of list) {
      put([...black, ...white], place, both, 1, 100);
      put(black, place, b, 1, 100);
      put(white, place, w, 1, 100);
    }
  };
  // nobody lists swarm levels, so swarms only get checked by place
  swarms(B, W, [
    ["Route 1", ["Farfetch'd"]], ["Route 2", ["Wynaut"]], ["Route 3", [], ["Volbeat"], ["Illumise"]], ["Route 4", ["Hippopotas"]],
    ["Route 5", ["Smeargle"]], ["Route 6", [], ["Plusle"], ["Minun"]], ["Route 7", ["Sentret"]], ["Route 8", ["Croagunk"]],
    ["Route 9", [], ["Houndour"], ["Poochyena"]], ["Route 10", ["Tyrogue"]], ["Route 11", [], ["Shroomish"], ["Paras"]], ["Route 12", ["Doduo"]],
    ["Route 13", ["Shuppet"]], ["Route 14", ["Yanma"]], ["Route 15", ["Mankey"]], ["Route 16", ["Pineco"]], ["Route 18", ["Exeggcute"]],
  ]);
  swarms(B2, W2, [
    ["Route 1", ["Farfetch'd"]], ["Route 3", [], ["Volbeat"], ["Illumise"]], ["Route 5", ["Natu"]], ["Route 6", [], ["Plusle"], ["Minun"]],
    ["Route 7", ["Furret"]], ["Route 8", ["Quagsire"]], ["Route 9", ["Swalot"]], ["Route 11", ["Masquerain"]], ["Route 12", ["Doduo"]],
    ["Route 13", ["Swellow"]], ["Route 15", ["Fearow"]], ["Route 16", ["Pineco"]], ["Route 18", ["Hoppip"]],
    ["Route 20", [], ["Sudowoodo"], ["Mr. Mime"]], ["Route 22", [], ["Ariados"], ["Ledian"]], ["Dreamyard", ["Hypno"]],
    ["Desert Resort", ["Hippowdon"]], ["Abundant Shrine", ["Slowpoke"]], ["Reversal Mountain", ["Cacturne"]],
  ]);
  const BW = [20, 21], B2W2 = [22, 23];
  put(BW, "Liberty Garden", ["Victini"], 15);
  put(BW, "Desert Resort", ["Darmanitan"], 35);
  put(BW, "Relic Castle", ["Volcarona"], 70);
  put(BW, "Guidance Chamber", ["Cobalion"], 42);
  put(BW, "Trial Chamber", ["Terrakion"], 42);
  put(BW, "Rumination Field", ["Virizion"], 42);
  put(BW, "Giant Chasm", ["Kyurem"], 75);
  put(BW, "N's Castle", ["Reshiram", "Zekrom"], 50);
  put(BW, "Abundant Shrine", ["Landorus"], 70);
  put(BW, "Lostlorn Forest", ["Zoroark"], 25);
  put(BW, "Dreamyard", ["Pansage", "Pansear", "Panpour"], 10);
  put(B, "*", ["Tornadus"], 40);
  put(W, "*", ["Thundurus"], 40);
  put(B2W2, "Rocky Mountain Room", ["Regirock"], 65);
  put(B2W2, "Glacier Room", ["Regice"], 65);
  put(B2W2, "Iron Room", ["Registeel"], 65);
  put(B2W2, "Twist Mountain", ["Regigigas"], 68);
  put(B2W2, "Giant Chasm", ["Kyurem"], 70);
  put(B2, "Dragonspiral Tower", ["Zekrom"], 70);
  put(W2, "Dragonspiral Tower", ["Reshiram"], 70);
  put(B2, "Dreamyard", ["Latios"], 68);
  put(W2, "Dreamyard", ["Latias"], 68);
  for (const lv of [45, 65]) {
    put(B2W2, "Route 13", ["Cobalion"], lv);
    put(B2W2, "Route 22", ["Terrakion"], lv);
    put(B2W2, "Route 11", ["Virizion"], lv);
  }
  put(B2W2, "Route 6", ["Deerling"], 30);
  put(B2W2, "Marvelous Bridge", ["Cresselia"], 68);
  put(B2W2, "Reversal Mountain", ["Heatran"], 68);
  put(B2W2, "Nacrene City", ["Uxie"], 65);
  put(B2W2, "Celestial Tower", ["Mesprit"], 65);
  put(B2W2, "Route 23", ["Azelf"], 65);
  put(B2W2, "Relic Castle", ["Volcarona"], 65);
  put(B2W2, "Aspertia City", ["Snivy", "Tepig", "Oshawott"], 5);
  put(B2W2, "Castelia City", ["Eevee"], 10);
  put(B2W2, "Driftveil City", ["Zorua"], 25);
  put(B2W2, "Floccesy Town", ["Gible", "Dratini"], 1);
  put([...BW, ...B2W2], "Marvelous Bridge", ["Magikarp"], 5);
}

{
  const L6 = JSON.parse(readFileSync(join(dirname(out), "gen6.json"), "utf8")).locations;
  const at = (name) => Object.keys(L6).filter((k) => L6[k] === name).map(Number);
  const fossils = ["Tyrunt", "Amaura", "Omanyte", "Kabuto", "Aerodactyl", "Lileep", "Anorith", "Cranidos", "Shieldon", "Tirtouga", "Archen"];
  for (const g of [24, 25]) for (const a of at("Ambrette Town")) for (const n of fossils) add(g, a, Dex.species.get(n).num, 20, 20);
  // soaring covers the sky encounters and every mirage spot legendary, too much to pin down
  for (const g of [26, 27]) {
    for (const a of at("Soaring in the sky")) add(g, a, 0, 1, 100);
    add(g, "*", Dex.species.get("Kecleon").num, 1, 100);
  }
}

const crystal = repo("pokecrystal", [
  "/data/wild/", "/data/maps/maps.asm", "/constants/map_constants.asm", "/constants/landmark_constants.asm", "/maps/*.asm",
]);
{
  const read = (f) => readFileSync(join(crystal, f), "utf8");
  const mon = (name) => species("SPECIES_" + name);
  const consts = [...read("constants/map_constants.asm").matchAll(/^\s*map_const\s+(\w+)/gm)].map((x) => x[1]);
  const rows = [...read("data/maps/maps.asm").matchAll(/^\s*map\s+(\w+),\s*\w+,\s*(\w+),\s*(LANDMARK_\w+),\s*[^,]+,\s*\w+,\s*\w+,\s*(FISHGROUP_\w+)/gm)];
  if (consts.length !== rows.length) throw new Error(`crystal maps ${consts.length} vs ${rows.length}`);
  const marks = {};
  let n = 0;
  for (const l of read("constants/landmark_constants.asm").split("\n")) {
    if (/^\s*DEF NUM_LANDMARKS/.test(l)) break;
    const k = l.match(/^\s*const\s+(LANDMARK_\w+)/);
    if (k) marks[k[1]] = n++;
  }
  const maps = new Map();
  rows.forEach(([, name, env, mark, fish], i) => {
    const at = { name, mark: marks[mark], fish, outside: !/INDOOR|GATE/.test(env) };
    if (!at.mark) return;
    maps.set(consts[i], at);
    maps.set(name, at);
  });
  const place = (key) => maps.get(key)?.mark;
  const C = (at, sp, lo, hi) => at && add("c2", at, sp, lo, hi);

  for (const f of ["johto_grass", "kanto_grass", "swarm_grass", "johto_water", "kanto_water", "swarm_water"]) {
    // surfing tacks 0-4 levels on, grass levels are exact
    const extra = f.endsWith("water") ? 4 : 0;
    for (const b of read(`data/wild/${f}.asm`).split(/^\s*(?:def_\w+_wildmons|map_id)\s+/m).slice(1)) {
      const at = place(b.match(/^(\w+)/)[1]);
      for (const [, lv, name] of b.matchAll(/^\s*db\s+(\d+),\s*(\w+)\s*(?:;.*)?$/gm)) C(at, mon(name), +lv, +lv + extra);
    }
  }

  const fish = read("data/wild/fish.asm");
  const timed = [...fish.matchAll(/^\s*db\s+(\w+),\s*(\d+),\s*(\w+),\s*(\d+)\s*;\s*(\d+)/gm)].map((x) => [[x[1], +x[2]], [x[3], +x[4]]]);
  const labels = {};
  for (const part of fish.split("TimeFishGroups:")[0].split(/^\.(\w+):/m).reduce((acc, s, i, a) => (i % 2 ? [...acc, [s, a[i + 1]]] : acc), [])) {
    const out = [];
    for (const [, a, b] of part[1].matchAll(/^\s*db\s+[^,]+,\s*(\w+(?:\s+\d+)?)(?:,\s*(\d+))?/gm)) {
      const tg = a.match(/^time_group\s+(\d+)$/);
      if (tg) out.push(...timed[+tg[1]]);
      else out.push([a, +b]);
    }
    labels[part[0].toLowerCase().replace(/_/g, "")] = out;
  }
  const SWARM = { FISHGROUP_QWILFISH: "FISHGROUP_QWILFISH_SWARM", FISHGROUP_REMORAID: "FISHGROUP_REMORAID_SWARM" };
  for (const at of new Set(maps.values())) {
    if (!at.outside || at.fish === "FISHGROUP_NONE") continue;
    // english crystal turned route 44 into a pond but the european carts still fish up remoraid there like gold does
    const extra = at.name === "Route44" ? ["FISHGROUP_REMORAID", "FISHGROUP_REMORAID_SWARM"] : [];
    for (const g of [at.fish, SWARM[at.fish], ...extra].filter(Boolean)) {
      const key = g.replace("FISHGROUP_", "").toLowerCase().replace(/_/g, "");
      for (const rod of ["old", "good", "super"]) for (const [name, lv] of labels[key + rod] ?? []) C(at.mark, mon(name), lv, lv);
    }
  }

  const sets = {};
  for (const [, name, body] of read("data/wild/treemons.asm").matchAll(/^TreeMonSet_(\w+):([\s\S]*?)(?=^TreeMonSet_|(?![\s\S]))/gm)) {
    sets[name.toLowerCase()] = [...body.matchAll(/^\s*db\s+\d+,\s*(\w+),\s*(\d+)/gm)].map((x) => [x[1], +x[2]]);
  }
  for (const [, map, set] of read("data/wild/treemon_maps.asm").matchAll(/^\s*treemon_map\s+(\w+),\s*TREEMON_SET_(\w+)/gm)) {
    for (const [name, lv] of sets[set.toLowerCase()] ?? []) C(place(map), mon(name), lv, lv);
  }

  for (const [, name, lo, hi] of read("data/wild/bug_contest_mons.asm").matchAll(/^\s*db\s+\d+,\s*(\w+),\s*(\d+),\s*(\d+)/gm)) C(marks.LANDMARK_NATIONAL_PARK, mon(name), +lo, +hi);

  for (const [, list] of read("data/wild/roammon_maps.asm").matchAll(/^\s*roam_map\s+(.+)$/gm)) {
    for (const map of list.split(",").map((s) => s.trim())) for (const sp of [243, 244]) C(place(map), sp, 40, 40);
  }

  // plain givepoke writes down the map like a catch, the ones with an OT name count as gifts
  for (const f of readdirSync(join(crystal, "maps")).filter((f) => f.endsWith(".asm"))) {
    const at = place(f.replace(/\.asm$/, ""));
    const text = read(`maps/${f}`);
    for (const [, name, lv] of text.matchAll(/^\s*loadwildmon\s+(\w+),\s*(\d+)/gm)) C(at, mon(name), +lv, +lv);
    for (const [, args] of text.matchAll(/^\s*givepoke\s+(.+)$/gm)) {
      const a = args.split(";")[0].split(",").map((s) => s.trim());
      if (a.length <= 3 && /^\d+$/.test(a[1])) C(at, mon(a[0]), +a[1], +a[1]);
    }
  }
}

const prevo = {};
for (const s of Dex.species.all()) {
  if (s.num < 1 || s.forme || !s.prevo) continue;
  const p = Dex.species.get(s.prevo);
  if (p.exists && p.num !== s.num) prevo[s.num] = p.num;
}

// altering cave only ever had zubat, the wonder spots that were going to swap it out never went live. and nobody ever got the azure flute
for (const [g, at] of [[3, 210], [4, 183], [5, 183]]) if (games[g]?.[at]) games[g][at] = games[g][at].filter(([sp]) => sp === 41);
for (const g of [10, 11, 12]) if (games[g]?.[86]) delete games[g][86];

for (const t of Object.values(games)) for (const list of Object.values(t)) list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
await writeFile(out, JSON.stringify({ prevo, outbreaks: outbreakList, games, dens: denSpots, sv }));
const count = Object.values(games).reduce((n, t) => n + Object.values(t).reduce((k, l) => k + l.length, 0), 0);
console.log(`${count} encounter entries for games ${Object.keys(games).join(", ")}`);
if (missing.size) console.log("unknown species:", [...missing].join(" "));
