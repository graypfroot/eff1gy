import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "gen3-flags.json");
const work = join(tmpdir(), "eff1gy-pret");
mkdirSync(work, { recursive: true });
const FILES = ["include/global.h", "include/constants/flags.h", "include/constants/vars.h", "include/constants/global.h", "include/constants/opponents.h"];

function repo(name) {
  const dir = join(work, name);
  if (!existsSync(dir)) execFileSync("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", `https://github.com/pret/${name}.git`, dir]);
  execFileSync("git", ["-C", dir, "sparse-checkout", "add", ...FILES.map((f) => "/" + f)]);
  return dir;
}

function defines(text) {
  const raw = new Map();
  for (const line of text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n")) {
    const m = /^\s*#define\s+([A-Za-z0-9_]+)\s+(.+?)\s*(\/\/.*)?$/.exec(line);
    if (m) raw.set(m[1], m[2]);
  }
  const cache = new Map();
  const value = (name, depth = 0) => {
    if (cache.has(name)) return cache.get(name);
    const expr = raw.get(name);
    if (expr === undefined || depth > 20) return undefined;
    let bad = false;
    const js = expr.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (id) => {
      const v = value(id, depth + 1);
      if (v === undefined) bad = true;
      return String(v);
    });
    if (bad || !/^[0-9a-fA-Fx+\-*/%()<>|&~\s]+$/.test(js)) return undefined;
    const v = Function(`return (${js});`)();
    cache.set(name, v);
    return v;
  };
  return { names: [...raw.keys()], value };
}

function field(global, struct, pattern) {
  const start = global.search(new RegExp(`^struct ${struct}\\b`, "m"));
  const end = global.indexOf("\n};", start);
  const body = global.slice(start, end);
  const m = new RegExp(`/\\*\\s*0x([0-9A-Fa-f]+)\\s*\\*/\\s*${pattern}`).exec(body);
  if (!m) throw new Error(`${struct}: no ${pattern}`);
  return parseInt(m[1], 16);
}

const GAMES = { e: "pokeemerald", frlg: "pokefirered", rs: "pokeruby" };
const result = {};
for (const [key, name] of Object.entries(GAMES)) {
  const dir = repo(name);
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  const global = read("include/global.h");
  const d = defines(FILES.slice(1).map(read).join("\n"));
  const flagCount = /u8 flags\[FLAGS_COUNT\]/.test(global) ? d.value("FLAGS_COUNT") * 8 : d.value("FLAGS_COUNT");
  const varStart = d.value("VARS_START");
  const varCount = d.value("VARS_COUNT") ?? d.value("VARS_END") - varStart + 1;
  const skip = (n) => /UNUSED|^FLAG_TEMP_|^VAR_TEMP_|_START$|_END$|_COUNT$|^FLAG_HIDDEN_ITEMS_START|SPECIAL_FLAGS/.test(n);

  const flags = new Map();
  for (const n of d.names.filter((n) => n.startsWith("FLAG_") && !skip(n))) {
    const v = d.value(n);
    if (Number.isInteger(v) && v >= 0 && v < flagCount && !flags.has(v)) flags.set(v, n.slice(5));
  }
  const trainers = d.value("TRAINER_FLAGS_START");
  if (Number.isInteger(trainers)) {
    for (const n of d.names.filter((n) => n.startsWith("TRAINER_") && !/^TRAINER_(NONE|FLAGS|PIC|CLASS|ENCOUNTER|PARTY)|_COUNT$/.test(n))) {
      const v = d.value(n);
      const id = trainers + v;
      if (Number.isInteger(v) && v > 0 && id < flagCount && !flags.has(id)) flags.set(id, n);
    }
  }
  const vars = new Map();
  for (const n of d.names.filter((n) => n.startsWith("VAR_") && !skip(n))) {
    const v = d.value(n);
    if (Number.isInteger(v) && v >= varStart && v < varStart + varCount && !vars.has(v - varStart)) vars.set(v - varStart, n.slice(4));
  }

  result[key] = {
    flagsAt: field(global, "SaveBlock1", "u8 flags\\["),
    varsAt: field(global, "SaveBlock1", "u16 vars\\["),
    roamerAt: field(global, "SaveBlock1", "struct Roamer roamer;"),
    clockAt: field(global, "SaveBlock2", "struct Time localTimeOffset;"),
    berryAt: field(global, "SaveBlock2", "struct Time lastBerryTreeUpdate;"),
    flagCount,
    varCount,
    flags: [...flags].sort((a, b) => a[0] - b[0]),
    vars: [...vars].sort((a, b) => a[0] - b[0]),
  };
  console.log(`${key}: ${flags.size} flags of ${flagCount}, ${vars.size} vars of ${varCount}, flags at 0x${result[key].flagsAt.toString(16)}`);
}
writeFileSync(out, JSON.stringify(result) + "\n");
