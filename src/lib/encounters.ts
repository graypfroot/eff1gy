import raw from "../data/encounters.json";
import type { Mon, SaveFile } from "./model";

type Slot = [number, number, number];
const DATA = raw as unknown as { prevo: Record<string, number>; games: Record<string, Record<string, Slot[]>> };

const SPECIAL_MET = 253;

function family(species: number) {
  const out = [species];
  for (let s = DATA.prevo[species]; s; s = DATA.prevo[s]) out.push(s);
  return out;
}

function checked(save: SaveFile, m: Mon) {
  if (m.isEgg || m.bad || m.fateful || save.gen !== 3) return null;
  const table = DATA.games[m.originGame];
  if (!table || m.metLevel === 0 || m.metLocation >= SPECIAL_MET) return null;
  return table;
}

function slots(table: Record<string, Slot[]>, at: number, m: Mon) {
  const fam = family(m.species);
  return [...(table[at] ?? []), ...(table["*"] ?? [])].filter(([sp]) => fam.includes(sp));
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

const ORDER: Record<number, number[]> = { 1: [1, 2, 3, 4, 5], 2: [2, 1, 3, 4, 5], 3: [3, 2, 1, 4, 5], 4: [4, 5, 3, 2, 1], 5: [5, 4, 3, 2, 1] };

export function placeEncounter(save: SaveFile, m: Mon) {
  if (save.gen !== 3 || !ORDER[m.originGame]) return;
  for (const game of ORDER[m.originGame]) {
    const table = DATA.games[game];
    const options: Slot[] = [];
    const here = game === m.originGame ? slots(table, m.metLocation, m) : [];
    for (const [, lo, hi] of here) if (lo <= m.level) options.push([m.metLocation, lo, hi]);
    for (const [at, list] of Object.entries(table)) {
      if (at === "*" || options.length) continue;
      for (const [, lo, hi] of slots({ [at]: list }, Number(at), m)) if (lo <= m.level) options.push([Number(at), lo, hi]);
    }
    if (!options.length) continue;
    const off = ([, a, b]: Slot) => (m.metLevel < a ? a - m.metLevel : m.metLevel > b ? m.metLevel - b : 0);
    const [at, lo, hi] = options.reduce((best, o) => (off(o) < off(best) ? o : best));
    m.originGame = game;
    m.metLocation = at;
    m.metLevel = Math.max(lo, Math.min(hi, m.metLevel, m.level));
    return;
  }
}

export function fixEncounter(save: SaveFile, m: Mon) {
  if (checked(save, m) && encounterIssue(save, m)) placeEncounter(save, m);
}
