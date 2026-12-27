import { t } from "./i18n";
import raw from "../data/encounters.json";
import rawSpots from "../data/spots.json";
import GEN1_LEVELS from "../data/gen1-levels.json";
import rawEvolve from "../data/evolve-levels.json";
import type { Mon, SaveFile } from "./model";

type Slot = [number, number, number];
// a spot can also know what gen 4 says it stood on (or -1 if nobody's seen one there, the game's data just says so), the moves a gift came with, and if it always has the same middle size like one off catches do
// and for one-offs, everything the game decides for you
export interface Same { p?: number; iv?: number[]; n?: number; a?: number; t?: number; s?: 0; f?: 1; b?: number; g?: 1; x?: number; r?: 1 }
type Spot = [at: number, lo: number, hi: number, ground?: number, relearn?: number[], middle?: number, same?: Same];
type Table = Record<string, Slot[]>;
const DATA = raw as unknown as { prevo: Record<string, number>; outbreaks: number[][]; games: Record<string, Table>; dens?: Record<string, number[]>; sv: { regions: Table; places: Record<string, string> } };
// scarlet and violet only know the region, every place in it has the same list
for (const g of [50, 51]) DATA.games[g] = Object.fromEntries(Object.entries(DATA.sv.places).map(([at, region]) => [at, DATA.sv.regions[region]]));

// one catch per species and game that real pokemon have had. the tables say what's possible, this says what's normal
const SPOTS = rawSpots as unknown as Record<string, Record<string, Spot>>;
// the ones that roam the whole map can be met on any route, so they get one
export const ROAM: Record<number, number> = { 1: 25, 2: 25, 3: 25, 4: 101, 5: 101, 7: 177, 8: 177, 10: 20, 11: 20, 12: 20, 20: 18, 21: 18 };
const FLOCCESY = 122;

const PAL_PARK = 55;
const POKEWALKER = 233;
const POKE_TRANSFER = 30001;
const GEN_OF: Record<number, number> = {
  1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 7: 4, 8: 4, 10: 4, 11: 4, 12: 4,
  20: 5, 21: 5, 22: 5, 23: 5, 24: 6, 25: 6, 26: 6, 27: 6, 30: 7, 31: 7, 32: 7, 33: 7, 42: 7, 43: 7, 44: 8, 45: 8, 47: 8, 48: 8, 49: 8, 50: 9, 51: 9, 52: 9,
};
const ORDER: Record<number, number[]> = {
  1: [1, 2, 3, 4, 5], 2: [2, 1, 3, 4, 5], 3: [3, 2, 1, 4, 5], 4: [4, 5, 3, 2, 1], 5: [5, 4, 3, 2, 1],
  7: [7, 8, 12, 10, 11], 8: [8, 7, 12, 10, 11], 10: [10, 11, 12, 7, 8], 11: [11, 10, 12, 7, 8], 12: [12, 10, 11, 7, 8],
  20: [20, 21, 22, 23], 21: [21, 20, 23, 22], 22: [22, 23, 20, 21], 23: [23, 22, 21, 20],
  24: [24, 25, 26, 27], 25: [25, 24, 27, 26], 26: [26, 27, 24, 25], 27: [27, 26, 25, 24],
  30: [30, 31, 32, 33], 31: [31, 30, 33, 32], 32: [32, 33, 30, 31], 33: [33, 32, 31, 30],
  42: [42, 43], 43: [43, 42], 44: [44, 45], 45: [45, 44], 47: [47], 48: [48, 49], 49: [49, 48], 50: [50, 51], 51: [51, 50], 52: [52],
};
const FIRST: Record<number, number> = { 3: 3, 4: 12, 5: 21, 6: 24, 7: 30 };
// pikachu in emerald only lives in the safari zone and that broke like 3 tests
const SAFARI_SPOTS: Record<number, number[]> = { 3: [57, 136], 4: [52, 202] };

export function fromOutbreak(m: Mon) {
  const fam = family(m.species);
  // mixing records passes these around between ruby, sapphire and emerald
  const hoenn = m.originGame <= 3;
  return DATA.outbreaks.some(([game, at, sp, level]) => (hoenn ? game <= 3 : game === m.originGame) && at === m.metLocation && level === m.metLevel && fam.includes(sp));
}

export function family(species: number) {
  const out = [species];
  for (let s = DATA.prevo[species]; s; s = DATA.prevo[s]) out.push(s);
  return out;
}

function checked(save: SaveFile, m: Mon) {
  const og = GEN_OF[m.originGame];
  if (m.isEgg || m.bad || m.fateful || !og || (og >= 6 ? save.gen < og : og !== save.gen)) return null;
  const table = DATA.games[m.originGame];
  if (!table || m.x?.nSparkle) return null;
  if (save.gen === 3) return m.metLevel > 0 && m.metLocation < 253 ? table : null;
  if (save.gen === 4) return m.eggLocation === 0 && m.metLocation < 2000 && m.metLocation !== POKEWALKER ? table : null;
  const egg = m.eggLocation === 0 || m.eggLocation === 0xffff;
  return egg && m.metLocation < 30000 && table[m.metLocation] ? table : null;
}

// crystal writes down where and at what level, 0 means it came from gold/silver, 1 means it hatched
function crystal(save: SaveFile, m: Mon) {
  if (save.gen !== 2 || m.isEgg || m.bad || !m.metLocation || m.metLocation >= 126 || m.metLevel === 1) return null;
  return DATA.games.c2 ?? null;
}

function slots(table: Table, at: number | string, m: Mon) {
  const fam = family(m.species);
  return [...(table[at] ?? []), ...(table["*"] ?? [])].filter(([sp]) => sp === 0 || fam.includes(sp));
}

// true when this exact pokemon is wild where it was met, so it never had to evolve to get here
export function caughtEvolved(m: Mon) {
  const list = DATA.games[m.originGame]?.[m.metLocation] ?? [];
  return list.some(([sp, lo, hi]) => sp === m.species && m.metLevel >= lo && m.metLevel <= hi);
}

export const densIn = (game: number) => DATA.dens?.[game] ?? [];

// walking around where it was met, the rows that go from 15 to 70 are what the dens there can have
export function wildThere(m: Mon) {
  const fam = family(m.species);
  return (DATA.games[m.originGame]?.[m.metLocation] ?? []).some(([sp, lo, hi]) => fam.includes(sp) && !(lo === 15 && hi === 70) && m.metLevel >= lo && m.metLevel <= hi);
}

// "5, 30-45" when there's a gap, so it doesn't look like it should've been fine
function rangeOf(fits: Slot[]) {
  const runs: [number, number][] = [];
  for (const [, lo, hi] of [...fits].sort((a, b) => a[1] - b[1])) {
    const last = runs.at(-1);
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else runs.push([lo, hi]);
  }
  const show = runs.length > 4 ? [[runs[0][0], runs.at(-1)![1]]] : runs;
  return show.map(([lo, hi]) => (lo === hi ? lo : `${lo}-${hi}`)).join(", ");
}

export interface EncounterIssue {
  text: string;
  severe: boolean;
}

export function encounterIssue(save: SaveFile, m: Mon): EncounterIssue | null {
  const c2 = crystal(save, m);
  if (c2) {
    const name = save.data.species[m.species]?.n ?? "This Pokémon";
    const place = save.data.locations.get(m.metLocation) ?? `location ${m.metLocation}`;
    const fits = slots(c2, m.metLocation, m);
    if (!fits.length) return { text: t("{name} can't be found at {place} in {game}", { name, place, game: "Crystal" }), severe: true };
    if (fits.some(([, lo, hi]) => m.metLevel >= lo && m.metLevel <= hi)) return null;
    const lo = Math.min(...fits.map((f) => f[1]));
    const hi = Math.max(...fits.map((f) => f[2]));
    return { text: t("Met at level {level}, but {place} only has it at level {range}", { level: m.metLevel, place, range: lo === hi ? lo : `${lo}-${hi}` }), severe: true };
  }
  const table = checked(save, m);
  if (!table || fromOutbreak(m)) return null;
  const fits = slots(table, m.metLocation, m);
  const later = GEN_OF[m.originGame] !== save.gen || [48, 49].includes(m.originGame) !== (save.monExt === "pb8");
  const place = save.lists.locations.find(([v]) => v === m.metLocation)?.[1] ?? `location ${m.metLocation}`;
  const game = save.lists.games.find(([v]) => v === m.originGame)?.[1] ?? "its game";
  const name = save.data.species[m.species]?.n ?? "This Pokémon";
  // event raids came over the internet and arent in the game files, so a den spot only gets a soft warning
  const den = !!DATA.dens?.[m.originGame]?.includes(m.metLocation);
  if (!fits.length) return { text: later ? t("{name} can't be found where it was met in {game}", { name, game }) : t("{name} can't be found at {place} in {game}", { name, place, game }), severe: !den };
  // sos chains wander a few levels off the listed range, lanakila and blush mountain both do it. dexnav in oras goes way over, so oras only gets a floor. let's go spawns one over the top of every range
  const [under, over] = m.originGame >= 30 && m.originGame <= 33 ? [3, 5] : m.originGame === 26 || m.originGame === 27 ? [0, 100] : m.originGame === 42 || m.originGame === 43 ? [0, 1] : [0, 0];
  if (fits.some(([, lo, hi]) => m.metLevel >= lo - under && m.metLevel <= hi + over)) return null;
  const sv = m.originGame === 50 || m.originGame === 51;
  const lo = Math.min(...fits.map((f) => f[1]));
  const hi = Math.max(...fits.map((f) => f[2]));
  const range = sv ? rangeOf(fits) : lo === hi ? lo : `${lo}-${hi}`;
  return { text: later ? t("Met at level {level}, but it's only found there at level {range}", { level: m.metLevel, range }) : t("Met at level {level}, but {place} only has it at level {range}", { level: m.metLevel, place, range }), severe: true };
}

// ditto, unown, fossils from galar and the legendaries never come out of an egg. phione does
const NO_EGGS: [number, number][] = [
  [132, 132], [144, 146], [150, 151], [201, 201], [243, 245], [249, 251], [377, 386], [480, 488], [490, 494], [638, 649], [716, 721], [772, 773], [785, 809],
  [880, 883], [888, 898], [905, 905], [984, 995], [999, 1010], [1014, 1017], [1020, 1025],
];
export const breeds = (species: number) => !NO_EGGS.some(([a, b]) => species >= a && species <= b);

// these only ever come from the other region's version of what they used to be. the number is that one's form
const FROM_FORM: Record<number, number> = { 862: 1, 863: 2, 864: 1, 865: 1, 866: 1, 867: 1, 902: 2, 903: 1, 904: 1, 980: 1 };
export const formBefore = (m: Mon, species: number) => (species === m.species ? m.form : FROM_FORM[m.species] ?? m.form);

// and in galar and hisui these always evolve into the local one. the number is its form
const LOCAL: Record<string, Record<number, number>> = { pk8: { 110: 1, 122: 1 }, pa8: { 157: 1, 503: 1, 549: 1, 628: 1, 705: 1, 706: 1, 713: 1, 724: 1 } };
export function localForm(save: SaveFile, m: Mon) {
  const form = LOCAL[save.monExt]?.[m.species];
  const home = save.monExt === "pk8" ? m.originGame === 44 || m.originGame === 45 : m.originGame === 47;
  // someone else could have evolved it somewhere else and sent it back
  if (form === undefined || m.form === form || !home || m.x.handler || m.xs.htName || m.fateful || caughtEvolved(m) || m.metLocation >= 30000) return null;
  return form;
}

const EVOLVE = rawEvolve as Record<string, number>;
// the games where you can get an egg from someone else's pokemon
const EGGS = new Set([1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 20, 21, 22, 23, 24, 25, 26, 27, 30, 31, 32, 33, 44, 45, 48, 49, 50, 51]);
const REGIONAL = /Alola|Galar|Hisui|Paldea/;
// the tables don't know about forms. if only the other region's one gets caught there, this one doesn't
function wrongForm(save: SaveFile, game: number, m: Mon) {
  const forms = save.formOptions(m).filter(([, n]) => REGIONAL.test(n)).map(([v]) => v);
  if (!forms.length || !SPOTS[game]) return false;
  const has = (f: number) => family(m.species).some((sp) => SPOTS[game][f ? `${sp}-${f}` : sp]);
  return !has(m.form) && [0, ...forms].some((f) => f !== m.form && has(f));
}

// where one like this really gets caught. the form counts, an alolan vulpix and a normal one live in different places
function spotOf(game: number, m: Mon): Spot | null {
  // how high it has to be by now to have evolved from this one
  let need = 0;
  for (const [i, sp] of family(m.species).entries()) {
    const before = need;
    need = Math.max(need, EVOLVE[sp] ?? 0);
    if (before > m.level) continue;
    const form = formBefore(m, sp);
    const spot = form ? SPOTS[game]?.[`${sp}-${form}`] ?? (i && form === m.form ? SPOTS[game]?.[sp] : undefined) : SPOTS[game]?.[sp];
    // something that still has to evolve needs a level up after it's caught. 1 is for the ones where any will do, like espeon
    if (spot && spot[1] + (i && EVOLVE[m.species] ? 1 : 0) <= m.level) return spot;
  }
  return null;
}

export const seenCaught = (save: SaveFile, m: Mon) => (ORDER[save.ownGame] ?? [save.ownGame]).some((g) => { const s = spotOf(g, m); return !!s && s[3] !== -1; });

const WOBBUFFET = 202;

// how high it has to be to have evolved this far, 0 if it was caught like this or nobody can tell
export function evolvedAt(save: SaveFile, m: Mon) {
  if (save.gen < 3 || m.isEgg || m.fateful) return { level: 0, species: 0 };
  const hatched = (save.gen === 3 && m.metLevel === 0) || (m.eggLocation > 0 && m.eggLocation !== 0xffff);
  const table = hatched ? null : checked(save, m) ?? (save.monExt === "pk8" && m.metLocation === 162 ? DATA.games[m.originGame] : null);
  if ((!hatched && !table) || fromOutbreak(m)) return { level: 0, species: 0 };
  // a raid someone else hosted only says it was a den
  const den = m.metLocation === 162 && save.monExt === "pk8" ? densIn(m.originGame)[0] : m.metLocation;
  const here = table ? [...(table[den] ?? []), ...(table["*"] ?? [])] : [];
  let level = 0, species = 0;
  for (const sp of family(m.species)) {
    // wynaut only hatches with an incense, without one it's a wobbuffet right away
    if (hatched && sp === WOBBUFFET) break;
    if (here.some(([x, lo, hi]) => (x === sp || x === 0) && m.metLevel >= lo && m.metLevel <= hi + 5)) break;
    if ((EVOLVE[sp] ?? 0) > level) [level, species] = [EVOLVE[sp], sp];
  }
  return { level, species };
}

// the lowest level this exact pokemon ever is in the game, caught or evolved. 0 if nobody knows
export function lowestLevel(save: SaveFile, m: Mon) {
  if (save.gen === 1) return GEN1_LEVELS[m.species] ?? 0;
  const games = save.gen === 2 ? ["c2"] : ORDER[save.ownGame] ?? [save.ownGame];
  const caught = (sp: number, form = 0) => {
    const all = save.gen === 2
      ? Object.values(DATA.games.c2 ?? {}).flat().filter(([x]) => x === sp).map(([, lo]) => lo)
      : games.map((g) => SPOTS[g]?.[form ? `${sp}-${form}` : sp]?.[1] ?? 0).filter(Boolean);
    return all.length ? Math.min(...all) : 0;
  };
  if (save.gen === 2 && m.species === 150) return GEN1_LEVELS[150];
  let evolved = 0;
  for (const sp of family(m.species)) {
    const lo = caught(sp, sp === m.species ? m.form : 0);
    // it needs at least one level up to evolve
    if (lo) return Math.max(evolved, sp === m.species ? lo : lo + 1);
    evolved = Math.max(evolved, EVOLVE[sp] ?? 0);
  }
  return evolved;
}

function options(table: Table, m: Mon, prefer: number | null, game = 0, strict = false, save?: SaveFile) {
  const out: Spot[] = [];
  if (prefer !== null) for (const [sp, lo, hi] of slots(table, prefer, m)) if (sp && lo <= m.level) out.push([prefer, lo, hi]);
  if (out.length) return out;
  // only the other version has it
  if (strict && (SPOTS[game]?.[m.species] as unknown) === 0) return out;
  // and these only ever turn into their alolan form there
  if (strict && (game === 30 || game === 31) && !m.form && [26, 103, 105].includes(m.species)) return out;
  const spot = spotOf(game, m);
  if (spot) return [spot];
  // nobody's ever seen one caught here, but an egg of it is always fine
  if (strict && breeds(m.species) && EGGS.has(game)) return out;
  // too low for the real spot, or only the other version has it
  if (strict && (!breeds(m.species) || !EGGS.has(game)) && SPOTS[game]?.[m.species]) return out;
  if (strict && game >= 44 && game <= 52 && family(m.species).some((sp) => SPOTS[game][sp] || SPOTS[game ^ 1]?.[sp])) return out;
  if (strict && save && wrongForm(save, game, m)) return out;
  for (const at of Object.keys(table)) {
    if (at === "*") continue;
    for (const [sp, lo, hi] of slots({ [at]: table[at] }, at, m)) if (sp && lo <= m.level) out.push([Number(at), lo, hi]);
  }
  // a level 1 dratini or gible in black 2 and white 2 is benga's, and that one is always shiny
  const normal = out.filter(([at, lo, hi]) => !(lo === 1 && (hi === 100 || (at === FLOCCESY && (game === 22 || game === 23)))));
  if (normal.length) return normal;
  // swarms are listed at any level because nobody wrote theirs down, so they're no good for making one up
  if (strict && breeds(m.species)) return [];
  if (!out.length && ROAM[game] !== undefined) for (const [sp, lo, hi] of table["*"] ?? []) if (family(m.species).includes(sp) && lo <= m.level) out.push(GEN_OF[game] === 4 ? [ROAM[game], lo, hi, 2] : [ROAM[game], lo, hi]);
  return out;
}

export function stoodOn(m: Mon, ground: number) {
  for (const k of ["encounter", "encounterType"]) if (k in m.x) m.x[k] = Math.max(0, ground);
}

function tryGames(save: SaveFile, games: number[], m: Mon, keepPlace: boolean, strict = !keepPlace) {
  for (const game of games) {
    const table = DATA.games[game];
    if (!table) continue;
    const found = options(table, m, keepPlace && game === m.originGame ? m.metLocation : null, game, strict, save);
    if (!found.length) continue;
    const safari = SAFARI_SPOTS[GEN_OF[game]] ?? [];
    const off = ([at, a, b]: Spot) =>
      (m.metLevel < a ? a - m.metLevel : m.metLevel > b ? m.metLevel - b : 0) + (safari.includes(at) !== (m.ball === 5) ? 1000 : 0);
    const [at, lo, hi, ground, relearn, middle, same] = found.reduce((best, o) => (off(o) < off(best) ? o : best));
    if (strict) stoodOn(m, GEN_OF[game] === 4 ? ground ?? 0 : 0);
    if (strict && middle && "scale" in m.x) m.x.scale = middle > 1 ? middle : 128;
    if (strict && middle && game === 47) m.x.scale = m.x.height = m.x.weight = 127;
    if (strict && relearn?.length && save.has("relearn")) m.relearn = [...relearn];
    if (safari.length && safari.includes(at)) m.ball = 5;
    else if (safari.length && m.ball === 5) m.ball = 4;
    m.originGame = game;
    m.metLocation = at;
    m.metLevel = Math.max(lo, Math.min(hi, m.metLevel, m.level));
    m.eggLocation = 0;
    if (strict) comesWith(save, m, same ?? (GEN_OF[game] >= 6 && !breeds(m.species) && m.species !== 132 ? { p: 3 } : {}));
    else if (same && game === 52) comesWith(save, m, same);
    return true;
  }
  return false;
}

// one in a hundred tandemaus ends up as a family of three, and one in a hundred dunsparce gets a third segment
export function rareForm(m: Mon): boolean | null {
  return m.species === 925 ? m.form === 0 : m.species === 982 ? m.form === 1 : null;
}

// what the game decided for this one, if it's one of those
// z-a's gifts always come out with the same few things set, whatever else rolls
export function giftMismatch(save: SaveFile, m: Mon) {
  if (m.originGame !== 52 || m.isEgg || m.bad) return false;
  const w = oneOff(m);
  if (!w) return false;
  if (w.iv) return w.iv.some((v, i) => v !== m.ivs[i]);
  if (w.p && m.ivs.filter((v) => v === save.maxIv).length < w.p) return true;
  return w.n !== undefined && m.nature !== w.n;
}

export function oneOff(m: Mon): Same | null {
  if (!m.metLocation || m.eggLocation % 0xffff) return null;
  for (const sp of family(m.species)) {
    const form = formBefore(m, sp), s = SPOTS[m.originGame]?.[form ? `${sp}-${form}` : sp] ?? SPOTS[m.originGame]?.[sp];
    if (s?.[6] && s[0] === m.metLocation && s[1] === m.metLevel) return s[6];
  }
  return null;
}

// legendaries get three perfect ivs from gen 6 on, and some have a lot more than that set in stone
export function comesWith(save: SaveFile, m: Mon, w: Same) {
  if (w.iv) m.ivs = [...w.iv];
  else if (w.p) {
    const best = [0, 1, 2, 3, 4, 5].sort((a, b) => m.ivs[b] - m.ivs[a]).slice(0, w.p);
    m.ivs = m.ivs.map((v, i) => (best.includes(i) ? save.maxIv : v));
  }
  if (w.n !== undefined) m.nature = w.n;
  if (w.x !== undefined) m.genderId = w.x;
  if (w.a !== undefined) {
    m.abilityNum = 1 << w.a;
    m.ability = save.info(m)?.ai?.[w.a] ?? m.ability;
  }
  if (w.t !== undefined && m.x.teraOrig !== undefined) m.x.teraOrig = w.t;
  if (w.s === 0 && save.isShiny(m)) save.setShiny(m, false);
  if (w.f) m.fateful = true;
  if (w.b) m.ball = w.b;
  if (w.r && m.metLevel === 100 && !m.ribbons.includes("Mightiest Mark")) m.ribbons = [...m.ribbons, "Mightiest Mark"];
  // raids hand them over with some dynamax levels already, more the harder it was
  if (save.monExt === "pk8" && (m.metLocation === 244 || m.metLocation === 162)) {
    const star = [15, 25, 35, 45, 55].filter((v) => m.metLevel >= v).length;
    m.x.dynamax = Math.max(m.x.dynamax ?? 0, m.metLocation === 244 ? 8 : [0, 1, 2, 3, 4, 6][star]);
  }
  if (save.monExt === "pk8" && m.species === 486) m.x.dynamax = 10;
}

function transfer(games: number[], m: Mon, at: number) {
  const found = games.map((g) => [g, DATA.games[g] ? options(DATA.games[g], m, null, g, !breeds(m.species))[0] : undefined] as const).find(([, s]) => s);
  if (!found) return false;
  const [game, spot] = found as [number, Spot];
  stoodOn(m, spot[3] ?? 0);
  if (spot[6]?.f) m.fateful = true;
  m.originGame = game;
  m.metLocation = at;
  m.metLevel = m.level;
  m.eggLocation = 0;
  return true;
}

// anew forgets where the pokemon says it's from, for ones that are being made from scratch
export function placeEncounter(save: SaveFile, m: Mon, ownGameOnly = false, anew = false): boolean {
  const ok = place(save, m, ownGameOnly, anew);
  if (save.monExt === "pb8" && !m.eggLocation) m.eggLocation = 0xffff;
  return ok;
}

function place(save: SaveFile, m: Mon, ownGameOnly: boolean, anew: boolean): boolean {
  const gen = save.gen;
  const og = GEN_OF[m.originGame];
  const keep = !anew;
  if (ownGameOnly && !(checked(save, m) && encounterIssue(save, m))) return true;
  if (save.monExt === "pb7") return !!ORDER[m.originGame]?.includes(42) && tryGames(save, ORDER[m.originGame], m, keep);
  if (og === 8 || og === 9 || ((og === 6 || og === 7) && gen > og)) {
    if (gen < og) return false;
    if (ownGameOnly && tryGames(save, [m.originGame], m, keep)) return true;
    return tryGames(save, ORDER[m.originGame], m, keep);
  }
  if (gen < 3 || gen > 7) return false;
  if (ownGameOnly && og === gen && tryGames(save, [m.originGame], m, keep)) return true;
  const own = og === gen ? m.originGame : FIRST[gen];
  if (tryGames(save, ORDER[own], m, keep)) return true;
  // an egg in this game beats bringing one over from an old one
  if (anew && breeds(m.species) && EGGS.has(save.ownGame)) return false;
  for (let g = gen - 1; g >= 5; g--) if (tryGames(save, ORDER[FIRST[g]], m, false)) return true;
  if (gen === 4) return transfer(ORDER[3], m, PAL_PARK);
  return gen >= 5 && (transfer(ORDER[12], m, POKE_TRANSFER) || transfer(ORDER[3], m, POKE_TRANSFER));
}

export function fixEncounter(save: SaveFile, m: Mon) {
  const c2 = crystal(save, m);
  if (c2) {
    if (!encounterIssue(save, m)) return;
    const found = options(c2, m, m.metLocation);
    if (!found.length) {
      m.metLevel = 0;
      m.metLocation = 0;
      m.otGender = 0;
      m.x.metTime = 0;
      return;
    }
    const off = ([, a, b]: Spot) => (m.metLevel < a ? a - m.metLevel : m.metLevel > b ? m.metLevel - b : 0);
    const [at, lo, hi] = found.reduce((best, o) => (off(o) < off(best) ? o : best));
    m.metLocation = at;
    m.metLevel = Math.max(lo, Math.min(hi, m.metLevel, m.level));
    return;
  }
  if (!checked(save, m) || !encounterIssue(save, m)?.severe) return;
  // every place in a region looks fine to us here, so go with one where it's really been caught
  if (m.originGame === 50 || m.originGame === 51) {
    const was = { metLocation: m.metLocation, metLevel: m.metLevel, originGame: m.originGame, relearn: [...m.relearn], x: { ...m.x } };
    if (placeEncounter(save, m, false, true) && !encounterIssue(save, m)) {
      if (m.x.obedience !== undefined) m.x.obedience = m.metLevel;
      return;
    }
    Object.assign(m, was);
  }
  placeEncounter(save, m);
  if (!checked(save, m) || !encounterIssue(save, m)?.severe) return;
  const fits = (ORDER[m.originGame] ?? [m.originGame])
    .flatMap((g) => Object.entries(DATA.games[g] ?? {}).flatMap(([at, list]) => (at === "*" ? [] : slots({ [at]: list, "*": DATA.games[g]["*"] ?? [] }, at, m))))
    .filter(([sp]) => sp);
  if (!fits.length || fits.some(([, lo]) => lo <= m.level)) return;
  save.setLevel(m, Math.min(100, ...fits.map(([, lo]) => lo)));
  placeEncounter(save, m);
}
