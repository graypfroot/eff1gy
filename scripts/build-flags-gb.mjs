import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "gb-flags.json");
const work = join(tmpdir(), "eff1gy-pret");
mkdirSync(work, { recursive: true });

function repo(name, files) {
  const dir = join(work, name);
  if (!existsSync(dir)) execFileSync("git", ["clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", `https://github.com/pret/${name}.git`, dir]);
  execFileSync("git", ["-C", dir, "sparse-checkout", "add", ...files.map((f) => "/" + f)]);
  return dir;
}

function events(file) {
  const out = [];
  let n = 0;
  let count = 0;
  const num = (s) => (s.startsWith("$") ? parseInt(s.slice(1), 16) : parseInt(s, 10));
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.replace(/;.*/, "").trim();
    let m;
    if ((m = /^const_def(?:\s+(\S+))?/.exec(line))) n = m[1] ? num(m[1]) : 0;
    else if ((m = /^const_skip(?:\s+(\S+))?/.exec(line))) n += m[1] ? num(m[1]) : 1;
    else if ((m = /^const_next\s+(\S+)/.exec(line))) n = num(m[1]);
    else if ((m = /^const\s+EVENT_([A-Z0-9_]+)/.exec(line))) {
      if (!/^TEMPORARY_UNTIL_MAP_RELOAD|UNUSED/.test(m[1]) && !out.some(([id]) => id === n)) out.push([n, m[1]]);
      n++;
    } else if ((m = /^const\s+/.exec(line))) n++;
    else if ((m = /^DEF\s+NUM_EVENTS\s+EQU\s+(\S+)/.exec(line))) count = m[1] === "const_value" ? n : num(m[1]);
  }
  return { count: count || Math.max(...out.map(([id]) => id)) + 1, flags: out };
}

const GAMES = {
  red: ["pokered", "constants/event_constants.asm"],
  yellow: ["pokeyellow", "constants/event_constants.asm"],
  gold: ["pokegold", "constants/event_flags.asm"],
  crystal: ["pokecrystal", "constants/event_flags.asm"],
};
const result = {};
for (const [key, [name, file]] of Object.entries(GAMES)) {
  const dir = repo(name, [file]);
  result[key] = events(join(dir, file));
  console.log(`${key}: ${result[key].flags.length} named of ${result[key].count}`);
}
writeFileSync(out, JSON.stringify(result) + "\n");
