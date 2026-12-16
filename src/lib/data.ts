import gen1 from "../data/gen1.json";
import gen2 from "../data/gen2.json";
import gen3 from "../data/gen3.json";

export interface SpeciesInfo {
  n: string;
  t: string[];
  s: number[];
  g: number;
  x: number;
  c: number;
  a?: string[];
  ai?: number[];
  h?: number;
  w?: number;
  f?: SpeciesInfo[];
}

export interface MoveInfo {
  n: string;
  t: string;
  pp: number;
}

export interface GenData {
  gen: number;
  maxSpecies: number;
  maxMove: number;
  species: (SpeciesInfo | null)[];
  moves: (MoveInfo | null)[];
  exp: number[][];
  items: Map<number, string>;
  locations: Map<number, string>;
  abilities?: string[];
  toNational: Map<number, number>;
  toInternal: Map<number, number>;
}

export interface RawData {
  species: (SpeciesInfo | null)[];
  moves: (MoveInfo | null)[];
  exp: number[][];
  items: Record<string, string>;
  locations: Record<string, string>;
  internal?: Record<string, number>;
  abilities?: string[];
}

const numMap = <T,>(o: Record<string, T>) => new Map(Object.entries(o).map(([k, v]) => [+k, v]));

export function loadData(gen: number, raw: RawData, fix: (d: GenData) => void = () => {}): GenData {
  const toNational = numMap(raw.internal ?? {});
  const d: GenData = {
    gen,
    maxSpecies: raw.species.length - 1,
    maxMove: raw.moves.length - 1,
    species: raw.species,
    moves: raw.moves,
    exp: raw.exp,
    items: numMap(raw.items),
    locations: numMap(raw.locations),
    abilities: raw.abilities,
    toNational,
    toInternal: new Map([...toNational].map(([k, v]) => [v, k])),
  };
  fix(d);
  return d;
}

export const DATA: Record<number, GenData> = {
  1: loadData(1, gen1 as unknown as RawData, (d) => {
    for (const k of [...d.items.keys()]) if (k > 250) d.items.delete(k);
  }),
  2: loadData(2, gen2 as unknown as RawData, (d) => {
    d.items.set(21, "Max Elixir");
    d.locations.set(0, "Unknown");
    d.locations.set(70, "Lavender Radio Tower");
    d.locations.set(89, "Route 23");
    d.locations.set(126, "Gift");
    d.locations.set(127, "Event");
  }),
  3: loadData(3, gen3 as unknown as RawData, (d) => {
    d.items.set(271, "Basement Key");
    d.locations.set(254, "In-game Trade");
    d.locations.set(255, "Fateful Encounter");
  }),
};

export const NATURES = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];

export const STAT_NAMES = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"];

export const TYPE_COLORS: Record<string, string> = {
  Normal: "#a8a77a", Fire: "#ee8130", Water: "#6390f0", Electric: "#f7d02c", Grass: "#7ac74c",
  Ice: "#96d9d6", Fighting: "#c22e28", Poison: "#a33ea1", Ground: "#e2bf65", Flying: "#a98ff3",
  Psychic: "#f95587", Bug: "#a6b91a", Rock: "#b6a136", Ghost: "#735797", Dragon: "#6f35fc",
  Dark: "#705746", Steel: "#b7b7ce", "???": "#68a090",
};

export function expForLevel(d: GenData, species: number, level: number) {
  const info = d.species[species];
  return info ? d.exp[info.x][level] : 0;
}

export function levelForExp(d: GenData, species: number, exp: number) {
  const info = d.species[species];
  if (!info) return 1;
  const table = d.exp[info.x];
  let level = 1;
  while (level < 100 && exp >= table[level + 1]) level++;
  return level;
}

export const maxPP = (d: GenData, move: number, ups: number) => {
  const base = d.moves[move]?.pp ?? 0;
  return base + Math.floor(base / 5) * ups;
};

export const itemName = (d: GenData, id: number) => (id === 0 ? "None" : d.items.get(id) ?? `#${id}`);
