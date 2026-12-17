import { readFileSync, readdirSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "rolldown";

const here = dirname(fileURLToPath(import.meta.url));
const root = process.env.EVENTS_GALLERY ?? join(here, "..", "..", "eff1gy-events-work", "EventsGallery", "Released");
const out = join(here, "..", "src", "data", "cards.json");

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const text = (b, o, n) => {
  let s = "";
  for (let i = 0; i < n; i += 2) {
    const c = b.readUInt16LE(o + i);
    if (!c || c === 0xffff) break;
    s += String.fromCharCode(c);
  }
  return s;
};

// which ribbon each bit on a gen 6 and 7 card is. these are numbers in ribbons.ts MODERN, matched against real event pokemon
const RIBBON67 = { 0: 33, 1: 34, 2: 35, 3: 22, 7: 28, 8: 36, 9: 29, 10: 30, 11: 31, 12: 32, 13: 26, 14: 27 };

// gen 6 and 7 wonder cards, the full versions just wrap the same 0x108 card at 0x208
function card67(b) {
  if (b[0x51] !== 0) return null;
  const species = b.readUInt16LE(0x82);
  if (!species) return null;
  const tid = b.readUInt16LE(0x68);
  const sid = b.readUInt16LE(0x6a);
  const recipient = !tid && !sid;
  return {
    id: b.readUInt16LE(0),
    sp: species,
    form: b[0x84],
    lv: b[0xd0],
    met: b[0xa8],
    loc: b.readUInt16LE(0xa6),
    eggLoc: b.readUInt16LE(0xa4),
    egg: b[0xd1] ? 1 : 0,
    ball: b[0x76],
    tid: recipient ? -1 : tid,
    sid: recipient ? -1 : sid,
    ot: recipient ? [] : [text(b, 0xb6, 0x1a)],
    otg: b[0xb5],
    shiny: b[0xa3],
    pid: b[0xa3] === 0 ? b.readUInt32LE(0xd4) : -1,
    nature: b[0xa0] === 0xff ? -1 : b[0xa0],
    gender: b[0xa1],
    ivs: [0xaf, 0xb0, 0xb1, 0xb2, 0xb3, 0xb4].map((o) => b[o]),
    ability: b[0xa2],
    relearn: [0, 2, 4, 6].map((k) => b.readUInt16LE(0xd8 + k)),
    lang: b[0x85],
    game: b[0x6c],
    rib: Object.entries(RIBBON67).filter(([bit]) => (b[0x74 + (bit >> 3)] >> (bit & 7)) & 1).map(([, r]) => r),
  };
}

// every switch card has the same pokemon block around the species, just moved around a bit per game
const SWITCH = {
  8: { size: 0x2d0, tid: 0x20, game: 0x24, pid: 0x2c, ot: 0x12c, step: 0x1c, names: 9, sp: 0x240, ivs: 0x26c, otg: 0x272, typed: true },
  "8b": { size: 0x2dc, tid: 0x20, game: 0x24, pid: 0x2c, ot: 0x150, step: 0x20, names: 9, sp: 0x288, ivs: 0x2b2, otg: 0x2b8 },
  "8a": { size: 0x2c8, tid: 0x18, game: 0x1c, pid: 0x24, ot: 0x124, step: 0x1c, names: 9, sp: 0x238, ivs: 0x264, otg: 0x26a },
  9: { size: 0x2c8, tid: 0x18, game: 0x1c, pid: 0x24, ot: 0x124, step: 0x1c, names: 9, sp: 0x238, ivs: 0x268, otg: 0x26e, typed: true },
  "9a": { size: 0x2c8, tid: 0x18, game: 0x1c, pid: 0x24, ot: 0x140, step: 0x1c, names: 10, sp: 0x270, ivs: 0x29a, otg: 0x2a0 },
};
const PLACEHOLDER_PID = 4000000002;
// when real ones got theirs. some were only out for a few weeks
const DAYS = JSON.parse(readFileSync(join(here, "data", "event-days.json"), "utf8"));

function cardSwitch(b, set) {
  const o = SWITCH[set];
  if (o.typed && b[0x11] !== 1) return null;
  const p = o.sp - 0x18;
  const species = b.readUInt16LE(o.sp);
  if (!species || species > 1100 || !b[p + 0x1c]) return null;
  const tid = b.readUInt16LE(o.tid);
  const sid = b.readUInt16LE(o.tid + 2);
  const recipient = !tid && !sid;
  const raw = b[p + 0x20];
  const pid = b.readUInt32LE(o.pid);
  const shiny = raw === 0 ? 3 : raw === 1 ? 1 : raw === 4 ? (pid === PLACEHOLDER_PID ? 1 : 0) : 2;
  const ots = recipient ? [] : [...new Set([...Array(o.names).keys()].map((i) => text(b, o.ot + i * o.step, 0x1a)).filter(Boolean))];
  return {
    id: b.readUInt16LE(8),
    // paldea numbers its own species differently on the inside
    sp: parseInt(set) === 9 ? old.toNational9(species) : species,
    form: b[p + 0x1a],
    lv: b[p + 0x1c],
    met: b[p + 0x21],
    loc: b.readUInt16LE(p + 2),
    eggLoc: b.readUInt16LE(p),
    egg: b[p + 0x1d] ? 1 : 0,
    ball: b.readUInt16LE(p + 4),
    tid: recipient ? -1 : tid,
    sid: recipient ? -1 : sid,
    ot: ots,
    otg: b[o.otg],
    shiny,
    // square ones on purpose
    square: raw === 3 ? 1 : 0,
    tera: set === "9" || set === 9 ? b[p + 0x22] : -1,
    dyn: set === 8 ? b[p + 0x22] : 0,
    gmax: set === "8" || set === 8 ? b[p + 0x23] & 1 : 0,
    day: DAYS[set]?.[`${species}-${tid}-${sid}`] ?? DAYS[set]?.[`${species}-${b.readUInt16LE(8)}`] ?? [],
    pid: shiny === 0 || raw === 3 ? pid : -1,
    // the ones straight from home have a fixed one, and that's usually just 0
    ec: raw === 4 && b.readUInt16LE(8) >= 9000 ? b.readUInt32LE(o.pid - 4) : -1,
    nature: b[p + 0x1e] === 0xff ? -1 : b[p + 0x1e],
    gender: b[p + 0x1b],
    ivs: [0, 1, 2, 3, 4, 5].map((i) => b[o.ivs + i]),
    ability: b[p + 0x1f],
    relearn: [0, 2, 4, 6].map((k) => b.readUInt16LE(p + 0x10 + k)),
    lang: 0,
    game: b.readUInt32LE(o.game),
    rib: [...b.subarray(o.ivs - 0x20, o.ivs)].filter((r) => r !== 0xff),
  };
}

// gen 5 cards list theirs in another order, matched against real event pokemon the same way
const RIBBON5 = { 0: 22, 1: 23, 2: 24, 3: 25, 4: 26, 5: 27, 6: 28, 7: 29, 8: 30, 9: 31, 10: 32, 11: 36 };

function card5(b) {
  const species = b.readUInt16LE(0x1a);
  if (b[0xb3] !== 1 || !species) return null;
  const ot = text(b, 0x4a, 0x10);
  const recipient = !ot;
  const raw = b[0x37];
  return {
    id: b.readUInt16LE(0xb0),
    sp: species,
    form: b[0x1c],
    lv: b[0x5b],
    met: b[0x3c],
    loc: b.readUInt16LE(0x3a),
    eggLoc: b.readUInt16LE(0x38),
    egg: b[0x5c] ? 1 : 0,
    ball: b[0x0e],
    tid: recipient ? -1 : b.readUInt16LE(0),
    sid: recipient ? -1 : b.readUInt16LE(2),
    ot: recipient ? [] : [ot],
    otg: b[0x5a],
    shiny: raw === 0 ? 3 : raw === 2 ? 2 : 1,
    pid: -1,
    nature: b[0x34] === 0xff ? -1 : b[0x34],
    gender: b[0x35],
    ivs: [0x43, 0x44, 0x45, 0x46, 0x47, 0x48].map((o) => b[o]),
    ability: b[0x36],
    relearn: [0, 0, 0, 0],
    lang: b[0x1d],
    game: 0,
    moves: [0, 2, 4, 6].map((k) => b.readUInt16LE(0x12 + k)).filter(Boolean),
    rib: Object.entries(RIBBON5).filter(([bit]) => (b.readUInt16LE(0x0c) >> bit) & 1).map(([, r]) => r),
  };
}

// gen 3 and 4 cards carry a whole pokemon, so just read it with eff1gy's own decoders
const bundle = join(tmpdir(), `eff1gy-cards-old-${process.pid}.mjs`);
await build({ input: join(here, "cards-old.ts"), output: { file: bundle, format: "esm" }, platform: "node", logLevel: "silent" });
const old = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

function cardOld(m, gen, id) {
  if (!m || !m.species) return null;
  const recipient = gen === 4 && !m.tid && !m.sid;
  return {
    id,
    sp: m.species,
    form: m.form,
    lv: gen === 3 ? m.metLevel : m.level,
    met: m.metLevel,
    // gen 4 cards only write the last bit of the place, the game puts 3000 in front
    loc: gen === 3 ? m.metLocation : m.isEgg ? -1 : 3000 + m.eggLocation,
    eggLoc: gen === 4 ? -1 : m.eggLocation,
    egg: m.isEgg ? 1 : 0,
    ball: m.ball,
    tid: recipient ? -1 : m.tid,
    sid: recipient ? -1 : m.sid,
    ot: recipient || !m.otName ? [] : [m.otName],
    otg: recipient ? 3 : m.otGender,
    // a 1 means the game rolls it when you get it
    // a 1 there means it gets rerolled until it isn't shiny
    shiny: gen !== 4 || !m.pid ? 1 : m.pid > 1 ? 0 : 3,
    pid: gen === 4 && m.pid > 1 ? m.pid : -1,
    nature: gen === 4 && m.pid > 1 ? m.pid % 25 : -1,
    gender: 3,
    ivs: [255, 255, 255, 255, 255, 255],
    ability: 4,
    relearn: [0, 0, 0, 0],
    lang: gen === 3 ? m.language : 0,
    game: m.isEgg || (gen === 3 && m.metLocation !== 255) ? 0 : m.originGame,
    moves: m.isEgg ? [] : m.moves.filter(Boolean),
    rib: gen === 4 ? m.ribbons.map((r) => old.MODERN.indexOf(r)).filter((r) => r >= 0) : [],
    fateful: gen === 3 && m.fateful ? 1 : 0,
  };
}

const title = (f) =>
  basename(f)
    .replace(/\.\w+$/, "")
    .replace(/^(?:\S+\s+)?\S+\s+-\s+/, "")
    .replace(/\s*\((?:[A-Z]{3}(?:-[A-Z]{3})*|Rev\. ?\d+|[MFP]|Inactive|[0-9A-F]{4,8}|Hex Extracted)\)/g, "")
    .replace(/^(Simulated|\(Trainer\))\s+/g, "")
    .replace(/^(Simulated|\(Trainer\))\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();

// gen 4 and 5 events only reached games in their own language, and the file says which. no tag means nobody knows, so it could be any
const LANGS = { JPN: 1, ENG: 2, FRE: 3, ITA: 4, GER: 5, SPA: 7, KOR: 8, CHS: 9, CHT: 10 };
const langsOf = (f) => {
  const tags = [...basename(f).matchAll(/\(([A-Z]{3}(?:-[A-Z]{3})*)\)/g)].flatMap((x) => x[1].split("-"));
  const dir = basename(dirname(f));
  const known = [...new Set([...tags, dir])].map((x) => LANGS[x]).filter(Boolean);
  return known.length ? known : [0];
};

// and which games it was for, like "0159 BWB2W2 - ". real gen 4 and 6 ones turn up outside of these, so only gen 5 and 7 get them
const GAMES = { BWB2W2: [20, 21, 22, 23], BW: [20, 21], B2W2: [22, 23], B: [21], W: [20], B2: [23], W2: [22],
  XYORAS: [24, 25, 26, 27], XY: [24, 25], ORAS: [26, 27], X: [24], Y: [25], OR: [27], AS: [26],
  SMUSUM: [30, 31, 32, 33], SM: [30, 31], USUM: [32, 33], S: [30], M: [31], US: [32], UM: [33], SUS: [30, 32], MUM: [31, 33] };
const gamesOf = (f) => {
  const code = /^(?:\S+\s+)?(\S+)\s+-\s+/.exec(basename(f))?.[1];
  if (code && !GAMES[code]) strange.add(code);
  return GAMES[code] ?? [0];
};
const strange = new Set();

const SETS = { pk3: 3, wc4: 4, pcd: 4, pgt: 4, pgf: 5, wc6: 6, wc6full: 6, wc7: 7, wc7full: 7, wb7full: "7b", wc8: 8, wb8: "8b", wa8: "8a", wc9: 9, wa9: "9a" };
const cards = Object.fromEntries([...new Set(Object.values(SETS))].map((k) => [k, new Map()]));
let read = 0;
for (const f of walk(root)) {
  const ext = f.slice(f.lastIndexOf(".") + 1).toLowerCase();
  const set = SETS[ext];
  if (!set) continue;
  const gen = parseInt(set);
  const raw = readFileSync(f);
  let c;
  if (gen === 3) {
    if (raw.length !== 80 && raw.length !== 100) continue;
    c = cardOld(old.pk3(new Uint8Array(raw)), 3, 0);
  } else if (gen === 4) {
    if ((raw.length !== 0x358 && raw.length !== 0x104) || raw[0] !== 1) continue;
    c = cardOld(old.pk4(new Uint8Array(raw.subarray(8, 8 + 236))), 4, raw.length === 0x358 ? raw.readUInt16LE(0x150) : 0);
  } else if (gen === 5) {
    if (raw.length !== 0xcc) continue;
    c = card5(raw);
  } else if (SWITCH[set]) {
    if (raw.length !== SWITCH[set].size) continue;
    c = cardSwitch(raw, set);
  } else {
    const b = ext.endsWith("full") ? raw.subarray(raw.length - 0x108) : raw;
    if (b.length !== 0x108) continue;
    c = card67(b);
    // let's go keeps the trainer name per language in the wrapper instead
    if (c && set === "7b") {
      c.lang = 0;
      if (c.tid >= 0) c.ot = [...new Set([...Array(9).keys()].map((i) => text(raw, 0xee + i * 0x1a, 0x1a)).filter(Boolean))];
    }
  }
  if (!c) continue;
  read++;
  const key = JSON.stringify(c);
  const had = cards[set].get(key);
  // gen 3 and 4 cards don't say if they're shiny or what they hold, so neither should the name
  const name = gen <= 4 ? title(f).replace(/\bShiny\s+/, "").replace(/(\s*\([^)]*\))+$/, "") : title(f);
  const eng = /\(ENG\)/.test(f);
  const more = (old, add) => [...new Set([...(old ?? []), ...add])].sort((a, b) => a - b);
  const langs = more(had?.langs, gen === 4 || gen === 5 ? langsOf(f) : [0]);
  const games = more(had?.games, set === 5 || set === 7 ? gamesOf(f) : [0]);
  // real gen 6 ones don't stick to theirs, but a new one should
  const made = more(had?.made, set === 6 ? gamesOf(f) : [0]);
  if (!had || (eng && !had.eng) || (eng === had.eng && name.length < had.title.length)) cards[set].set(key, { ...c, title: name, eng, langs, games, made });
  else Object.assign(had, { langs, games, made });
}

// some gen 3 ones could have a boy or a girl as their trainer
const trainers = new Map();
for (const [key, c] of cards[3]) {
  const same = JSON.stringify({ ...c, otg: 0, title: "", eng: 0, langs: 0, games: 0, made: 0 });
  const other = trainers.get(same);
  if (!other) trainers.set(same, c);
  else if (other.otg !== c.otg) {
    other.otg = 3;
    cards[3].delete(key);
  }
}

const DEFAULTS = { id: 0, form: 0, eggLoc: 0, egg: 0, tid: -1, sid: -1, ot: [], otg: 3, shiny: 1, pid: -1, nature: -1, gender: 3, ec: -1, ivs: [255, 255, 255, 255, 255, 255], ability: 4, relearn: [0, 0, 0, 0], lang: 0, game: 0, rib: [], moves: [], fateful: 0, square: 0, tera: -1, dyn: 0, gmax: 0, day: [] };
const slim = ({ eng, langs, games, made, ...c }) =>
  Object.fromEntries(Object.entries({ ...c, ...(!c.lang && !langs.includes(0) ? { langs } : {}), ...(!c.game && !games.includes(0) && games.length < 4 ? { games } : {}), ...(!c.game && !made.includes(0) && made.length < 4 ? { made } : {}) }).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k]) && !(k === "met" && v === c.lv)));
const json = Object.fromEntries(Object.entries(cards).map(([g, m]) => [g, [...m.values()].sort((a, b) => a.sp - b.sp || a.id - b.id).map(slim)]));
if (strange.size) console.log("game codes nobody knows:", [...strange].join(" "));
await writeFile(out, JSON.stringify(json));
console.log(`read ${read} pokemon cards, kept ${Object.values(json).reduce((n, l) => n + l.length, 0)} unique (${Object.entries(json).map(([g, l]) => `gen ${g}: ${l.length}`).join(", ")})`);
