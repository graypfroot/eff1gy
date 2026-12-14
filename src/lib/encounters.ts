import raw from "../data/encounters.json";
import type { Mon, SaveFile } from "./model";

type Slot = [number, number, number];
type Table = Record<string, Slot[]>;
const DATA = raw as unknown as { prevo: Record<string, number>; games: Record<string, Table> };

const GEN3 = [1, 2, 3, 4, 5];
const PAL_PARK = 55;
const POKEWALKER = 233;
const ORDER: Record<number, number[]> = {
  1: [1, 2, 3, 4, 5], 2: [2, 1, 3, 4, 5], 3: [3, 2, 1, 4, 5], 4: [4, 5, 3, 2, 1], 5: [5, 4, 3, 2, 1],
  7: [7, 8, 12, 10, 11], 8: [8, 7, 12, 10, 11], 10: [10, 11, 12, 7, 8], 11: [11, 10, 12, 7, 8], 12: [12, 10, 11, 7, 8],
};

function family(species: number) {
  const out = [species];
  for (let s = DATA.prevo[species]; s; s = DATA.prevo[s]) out.push(s);
  return out;
}

function checked(save: SaveFile, m: Mon) {
  if (m.isEgg || m.bad || m.fateful) return null;
  const table = DATA.games[m.originGame];
  if (!table) return null;
  if (save.gen === 3 && GEN3.includes(m.originGame)) return m.metLevel > 0 && m.metLocation < 253 ? table : null;
  if (save.gen === 4 && !GEN3.includes(m.originGame)) return m.eggLocation === 0 && m.metLocation < 2000 && m.metLocation !== POKEWALKER ? table : null;
  return null;
}

function slots(table: Table, at: number | string, m: Mon) {
  const fam = family(m.species);
  return [...(table[at] ?? []), ...(table["*"] ?? [])].filter(([sp]) => sp === 0 || fam.includes(sp));
}

export interface EncounterIssue {
  text: string;
  severe: boolean;
}

export function encounterIssue(save: SaveFile, m: Mon): EncounterIssue | null {
  const table = checked(save, m);
  if (!table) return null;
  const fits = slots(table, m.metLocation, m);
  const place = save.lists.locations.find(([v]) => v === m.metLocation)?.[1] ?? `location ${m.metLocation}`;
  const game = save.lists.games.find(([v]) => v === m.originGame)?.[1] ?? "its game";
  const name = save.data.species[m.species]?.n ?? "This Pokémon";
  if (!fits.length) return { text: `${name} can't be found at ${place} in ${game}`, severe: true };
  if (fits.some(([, lo, hi]) => m.metLevel >= lo && m.metLevel <= hi)) return null;
  const lo = Math.min(...fits.map((f) => f[1]));
  const hi = Math.max(...fits.map((f) => f[2]));
  return { text: `Met at level ${m.metLevel}, but ${place} only has it at level ${lo === hi ? lo : `${lo}-${hi}`}`, severe: true };
}

function options(table: Table, m: Mon, prefer: number | null) {
  const out: Slot[] = [];
  if (prefer !== null) for (const [sp, lo, hi] of slots(table, prefer, m)) if (sp && lo <= m.level) out.push([prefer, lo, hi]);
  if (out.length) return out;
  for (const at of Object.keys(table)) {
    if (at === "*") continue;
    for (const [sp, lo, hi] of slots({ [at]: table[at] }, at, m)) if (sp && lo <= m.level) out.push([Number(at), lo, hi]);
  }
  return out;
}

export function placeEncounter(save: SaveFile, m: Mon) {
  const games = ORDER[m.originGame];
  if (!games || (save.gen === 3) !== GEN3.includes(m.originGame) || save.gen > 4) return;
  for (const game of games) {
    const table = DATA.games[game];
    if (!table) continue;
    const found = options(table, m, game === m.originGame ? m.metLocation : null);
    if (!found.length) continue;
    const off = ([, a, b]: Slot) => (m.metLevel < a ? a - m.metLevel : m.metLevel > b ? m.metLevel - b : 0);
    const [at, lo, hi] = found.reduce((best, o) => (off(o) < off(best) ? o : best));
    m.originGame = game;
    m.metLocation = at;
    m.metLevel = Math.max(lo, Math.min(hi, m.metLevel, m.level));
    return;
  }
  if (save.gen !== 4) return;
  for (const game of ORDER[3]) {
    if (!options(DATA.games[game], m, null).length) continue;
    m.originGame = game;
    m.metLocation = PAL_PARK;
    m.metLevel = m.level;
    m.eggLocation = 0;
    return;
  }
}

export function fixEncounter(save: SaveFile, m: Mon) {
  if (checked(save, m) && encounterIssue(save, m)) placeEncounter(save, m);
}
